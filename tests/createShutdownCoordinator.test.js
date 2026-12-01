'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createShutdownCoordinator, ShutdownTimeoutError } = require('../utils/createShutdownCoordinator');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const never = () => new Promise(() => { });

// ---------- Priority & ordering ----------

test('runs tasks by priority, highest first', async () => {
    const order = [];
    const s = createShutdownCoordinator();
    s.register('db', () => order.push('db'), { priority: 10 });
    s.register('http', () => order.push('http'), { priority: 20 });
    s.register('cache', () => order.push('cache'), { priority: 5 });

    await s.execute();
    assert.deepEqual(order, ['http', 'db', 'cache']);
});

test('equal priorities run in registration order', async () => {
    const order = [];
    const s = createShutdownCoordinator();
    s.register('a', () => order.push('a'), { priority: 1 });
    s.register('b', () => order.push('b'), { priority: 1 });
    s.register('c', () => order.push('c'), { priority: 1 });

    await s.execute();
    assert.deepEqual(order, ['a', 'b', 'c']);
});

test('tasks without priority default to 0 and keep registration order', async () => {
    const order = [];
    const s = createShutdownCoordinator();
    s.register('first', () => order.push('first'));
    s.register('second', () => order.push('second'));
    s.register('urgent', () => order.push('urgent'), { priority: 1 });

    await s.execute();
    assert.deepEqual(order, ['urgent', 'first', 'second']);
});

test('tasks run sequentially, not in parallel', async () => {
    const events = [];
    const s = createShutdownCoordinator();
    s.register('slow', async () => {
        events.push('slow:start');
        await sleep(30);
        events.push('slow:end');
    }, { priority: 2 });
    s.register('fast', async () => {
        events.push('fast:start');
        events.push('fast:end');
    }, { priority: 1 });

    await s.execute();
    assert.deepEqual(events, ['slow:start', 'slow:end', 'fast:start', 'fast:end']);
});

// ---------- Failures ----------

test('a rejecting task does not stop remaining tasks', async () => {
    const order = [];
    const boom = new Error('boom');
    const s = createShutdownCoordinator();
    s.register('bad', async () => { throw boom; }, { priority: 3 });
    s.register('good1', () => order.push('good1'), { priority: 2 });
    s.register('good2', () => order.push('good2'), { priority: 1 });

    const result = await s.execute();

    assert.deepEqual(order, ['good1', 'good2']);
    assert.equal(result.state, 'failed');
    assert.equal(result.failed.length, 1);
    assert.equal(result.failed[0].name, 'bad');
    assert.equal(result.failed[0].error, boom);
    assert.equal(result.failed[0].timedOut, false);
    assert.deepEqual(result.succeeded.map((t) => t.name), ['good1', 'good2']);
});

test('a synchronously throwing task is captured as a failure', async () => {
    const s = createShutdownCoordinator();
    s.register('sync-bad', () => { throw new Error('sync'); }, { priority: 2 });
    s.register('after', () => { }, { priority: 1 });

    const result = await s.execute();
    assert.equal(result.failed[0].name, 'sync-bad');
    assert.equal(result.failed[0].error.message, 'sync');
    assert.deepEqual(result.succeeded.map((t) => t.name), ['after']);
});

test('non-Error rejections are wrapped in an Error', async () => {
    const s = createShutdownCoordinator();
    s.register('weird', () => Promise.reject('just a string'));

    const result = await s.execute();
    assert.ok(result.failed[0].error instanceof Error);
    assert.equal(result.failed[0].error.message, 'just a string');
});

test('execute() never rejects even if every task fails', async () => {
    const s = createShutdownCoordinator();
    s.register('a', () => { throw new Error('a'); });
    s.register('b', () => Promise.reject(new Error('b')));

    const result = await s.execute();
    assert.equal(result.failed.length, 2);
    assert.equal(result.succeeded.length, 0);
});

// ---------- Timeout ----------

test('a task that never settles is reported as timed out', async () => {
    const s = createShutdownCoordinator({ timeout: 50 });
    s.register('stuck', never);

    const result = await s.execute();
    assert.equal(result.timedOut, true);
    assert.equal(result.state, 'failed');
    assert.equal(result.failed[0].name, 'stuck');
    assert.equal(result.failed[0].timedOut, true);
    assert.ok(result.failed[0].error instanceof ShutdownTimeoutError);
    assert.match(result.failed[0].error.message, /not cancelled/);
});

test('tasks after a timeout are skipped, not run', async () => {
    const ran = [];
    const s = createShutdownCoordinator({ timeout: 50 });
    s.register('stuck', never, { priority: 3 });
    s.register('later1', () => ran.push('later1'), { priority: 2 });
    s.register('later2', () => ran.push('later2'), { priority: 1 });

    const result = await s.execute();
    assert.deepEqual(ran, []);
    assert.deepEqual(result.skipped.map((t) => t.name), ['later1', 'later2']);
    assert.equal(result.state, 'failed');
});

test('the timeout is a total budget shared by all tasks', async () => {
    const s = createShutdownCoordinator({ timeout: 80 });
    s.register('a', () => sleep(50), { priority: 3 });
    s.register('b', () => sleep(200), { priority: 2 });
    s.register('c', () => { }, { priority: 1 });

    const start = Date.now();
    const result = await s.execute();
    const elapsed = Date.now() - start;

    assert.deepEqual(result.succeeded.map((t) => t.name), ['a']);
    assert.equal(result.failed[0].name, 'b');
    assert.equal(result.failed[0].timedOut, true);
    assert.deepEqual(result.skipped.map((t) => t.name), ['c']);
    assert.ok(elapsed < 180, `shutdown took too long: ${elapsed}ms`);
});

test('tasks that finish within the timeout complete normally', async () => {
    const s = createShutdownCoordinator({ timeout: 500 });
    s.register('quick', () => sleep(10));

    const result = await s.execute();
    assert.equal(result.timedOut, false);
    assert.equal(result.state, 'completed');
});

// ---------- Idempotent execute ----------

test('repeated execute() calls return the same result and run tasks once', async () => {
    let calls = 0;
    const s = createShutdownCoordinator();
    s.register('once', async () => { calls++; await sleep(10); });

    const p1 = s.execute();
    const p2 = s.execute();
    const r1 = await p1;
    const r2 = await p2;
    const r3 = await s.execute();

    assert.equal(calls, 1);
    assert.equal(p1, p2);
    assert.equal(r1, r2);
    assert.equal(r2, r3);
});

// ---------- Registration rules ----------

test('duplicate task names are rejected', () => {
    const s = createShutdownCoordinator();
    s.register('db', () => { });
    assert.throws(() => s.register('db', () => { }), /already registered/);
});

test('registration after shutdown starts is rejected', async () => {
    const s = createShutdownCoordinator();
    s.register('slow', () => sleep(20));

    const pending = s.execute();
    assert.throws(() => s.register('late', () => { }), /already started/);
    await pending;
    assert.throws(() => s.register('later', () => { }), /already started/);
});

test('invalid task names are rejected', () => {
    const s = createShutdownCoordinator();
    for (const bad of [undefined, null, 42, '', '   ', {}, []]) {
        assert.throws(() => s.register(bad, () => { }), TypeError);
    }
});

test('invalid handlers are rejected', () => {
    const s = createShutdownCoordinator();
    for (const bad of [undefined, null, 'fn', 42, {}]) {
        assert.throws(() => s.register('x', bad), TypeError);
    }
});

test('invalid priorities are rejected', () => {
    const s = createShutdownCoordinator();
    for (const bad of ['high', NaN, Infinity, null]) {
        assert.throws(() => s.register('x', () => { }, { priority: bad }), TypeError);
    }
});

test('invalid timeout configuration is rejected', () => {
    for (const bad of [0, -1, NaN, Infinity, '1000', null]) {
        assert.throws(() => createShutdownCoordinator({ timeout: bad }), TypeError);
    }
    assert.throws(() => createShutdownCoordinator({ timeout: 2147483648 }), RangeError);
    assert.throws(() => createShutdownCoordinator(null), TypeError);
    assert.throws(() => createShutdownCoordinator('nope'), TypeError);
});

// ---------- State & inspection ----------

test('state goes idle -> shutting-down -> completed', async () => {
    const s = createShutdownCoordinator();
    s.register('t', () => sleep(20));

    assert.equal(s.getState(), 'idle');
    const pending = s.execute();
    assert.equal(s.getState(), 'shutting-down');
    await pending;
    assert.equal(s.getState(), 'completed');
});

test('state goes to failed when a task fails', async () => {
    const s = createShutdownCoordinator();
    s.register('t', () => { throw new Error('x'); });

    await s.execute();
    assert.equal(s.getState(), 'failed');
});

test('getTasks() lists tasks in execution order without exposing handlers', () => {
    const s = createShutdownCoordinator();
    s.register('db', () => { }, { priority: 10 });
    s.register('http', () => { }, { priority: 20 });
    s.register('log', () => { });

    assert.deepEqual(s.getTasks(), [
        { name: 'http', priority: 20 },
        { name: 'db', priority: 10 },
        { name: 'log', priority: 0 },
    ]);
});

test('getTasks() returns a copy that cannot mutate internal state', () => {
    const s = createShutdownCoordinator();
    s.register('a', () => { });
    s.getTasks().pop();
    assert.equal(s.getTasks().length, 1);
});

// ---------- Edge cases ----------

test('executing with no tasks completes immediately', async () => {
    const s = createShutdownCoordinator();
    const result = await s.execute();

    assert.equal(result.state, 'completed');
    assert.equal(result.timedOut, false);
    assert.deepEqual(result.succeeded, []);
    assert.deepEqual(result.failed, []);
    assert.deepEqual(result.skipped, []);
});

test('tasks that resolve immediately succeed', async () => {
    const s = createShutdownCoordinator();
    s.register('instant', () => Promise.resolve());
    s.register('sync', () => { });

    const result = await s.execute();
    assert.equal(result.succeeded.length, 2);
    assert.equal(result.state, 'completed');
});

test('a failure followed by successful cleanup tasks is reported accurately', async () => {
    const s = createShutdownCoordinator();
    s.register('fails', () => { throw new Error('nope'); }, { priority: 2 });
    s.register('works', () => { }, { priority: 1 });

    const result = await s.execute();
    assert.deepEqual(result.failed.map((t) => t.name), ['fails']);
    assert.deepEqual(result.succeeded.map((t) => t.name), ['works']);
});
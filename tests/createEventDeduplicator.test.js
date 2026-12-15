const test = require('node:test');
const assert = require('node:assert/strict');

const { createEventDeduplicator } = require('../utils/createEventDeduplicator');

const makeClock = (start = 0) => {
  let current = start;
  return {
    now: () => current,
    advance: (ms) => {
      current += ms;
    },
    set: (value) => {
      current = value;
    },
  };
};

test('first occurrence is new and repeated identifier within TTL is duplicate', () => {
  const clock = makeClock(1000);
  const dedupe = createEventDeduplicator({ ttlMs: 5000, now: clock.now });

  assert.deepEqual(dedupe.check('order-event-42'), { duplicate: false, firstSeenAt: 1000 });

  clock.advance(4999);
  assert.deepEqual(dedupe.check('order-event-42'), { duplicate: true, firstSeenAt: 1000 });
});

test('identifier is new again exactly at TTL expiry and re-recorded', () => {
  const clock = makeClock(0);
  const dedupe = createEventDeduplicator({ ttlMs: 100, now: clock.now });

  dedupe.check('evt');
  clock.advance(100);

  assert.deepEqual(dedupe.check('evt'), { duplicate: false, firstSeenAt: 100 });
  clock.advance(50);
  assert.equal(dedupe.check('evt').duplicate, true);
});

test('multiple identifiers expire independently', () => {
  const clock = makeClock(0);
  const dedupe = createEventDeduplicator({ ttlMs: 100, now: clock.now });

  dedupe.check('a');
  clock.advance(60);
  dedupe.check('b');
  clock.advance(50);

  assert.equal(dedupe.check('a').duplicate, false);
  assert.equal(dedupe.check('b').duplicate, true);
});

test('cleanup removes nothing when no entries have expired', () => {
  const clock = makeClock(0);
  const dedupe = createEventDeduplicator({ ttlMs: 100, now: clock.now });

  dedupe.check('a');
  dedupe.check('b');
  clock.advance(99);

  assert.equal(dedupe.cleanup(), 0);
  assert.equal(dedupe.size(), 2);
});

test('cleanup removes all expired entries and keeps live ones', () => {
  const clock = makeClock(0);
  const dedupe = createEventDeduplicator({ ttlMs: 100, now: clock.now });

  dedupe.check('a');
  dedupe.check('b');
  clock.advance(60);
  dedupe.check('c');
  clock.advance(60);

  assert.equal(dedupe.cleanup(), 2);
  assert.equal(dedupe.size(), 1);
  assert.equal(dedupe.check('c').duplicate, true);
});

test('clear removes all tracked identifiers', () => {
  const clock = makeClock(0);
  const dedupe = createEventDeduplicator({ ttlMs: 100, now: clock.now });

  dedupe.check('a');
  dedupe.clear();

  assert.equal(dedupe.size(), 0);
  assert.equal(dedupe.check('a').duplicate, false);
});

test('clock that does not advance keeps identifiers as duplicates', () => {
  const clock = makeClock(500);
  const dedupe = createEventDeduplicator({ ttlMs: 100, now: clock.now });

  dedupe.check('x');
  for (let i = 0; i < 5; i++) {
    assert.equal(dedupe.check('x').duplicate, true);
  }
  assert.equal(dedupe.cleanup(), 0);
});

test('numeric identifiers are supported and distinct from string identifiers', () => {
  const clock = makeClock(0);
  const dedupe = createEventDeduplicator({ ttlMs: 100, now: clock.now });

  assert.equal(dedupe.check(7).duplicate, false);
  assert.equal(dedupe.check('7').duplicate, false);
  assert.equal(dedupe.check(7).duplicate, true);
});

test('invalid identifiers are rejected with a TypeError', () => {
  const dedupe = createEventDeduplicator({ ttlMs: 100, now: () => 0 });

  for (const bad of ['', '   ', null, undefined, {}, [], true, NaN, Infinity, () => {}]) {
    assert.throws(() => dedupe.check(bad), TypeError, `expected rejection for ${String(bad)}`);
  }
  assert.equal(dedupe.size(), 0);
});

test('invalid configuration is rejected with a TypeError', () => {
  for (const bad of [undefined, null, 'x', {}, { ttlMs: 0 }, { ttlMs: -1 }, { ttlMs: '100' }, { ttlMs: NaN }, { ttlMs: Infinity }]) {
    assert.throws(() => createEventDeduplicator(bad), TypeError);
  }
  assert.throws(() => createEventDeduplicator({ ttlMs: 100, now: 'not-a-function' }), TypeError);
});

test('caller-provided options object is not mutated', () => {
  const options = { ttlMs: 100 };
  const frozen = Object.freeze({ ...options });
  createEventDeduplicator(frozen);
  assert.deepEqual(options, { ttlMs: 100 });
});

test('handles a large number of tracked identifiers', () => {
  const clock = makeClock(0);
  const dedupe = createEventDeduplicator({ ttlMs: 1000, now: clock.now });

  for (let i = 0; i < 10000; i++) {
    assert.equal(dedupe.check(`evt-${i}`).duplicate, false);
  }
  assert.equal(dedupe.size(), 10000);
  clock.advance(1000);
  assert.equal(dedupe.cleanup(), 10000);
  assert.equal(dedupe.size(), 0);
});

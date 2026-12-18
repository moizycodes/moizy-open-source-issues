const test = require('node:test');
const assert = require('node:assert/strict');

const detectCircularDependencies = require('../utils/detectCircularDependencies');

test('detectCircularDependencies returns an empty array for an empty graph', () => {
  assert.deepEqual(detectCircularDependencies({}), []);
});

test('detectCircularDependencies returns an empty array when there are no cycles', () => {
  const graph = {
    'a.js': ['b.js', 'c.js'],
    'b.js': ['c.js'],
    'c.js': [],
  };
  assert.deepEqual(detectCircularDependencies(graph), []);
});

test('detectCircularDependencies detects a direct self-dependency', () => {
  assert.deepEqual(detectCircularDependencies({ 'a.js': ['a.js'] }), [['a.js', 'a.js']]);
});

test('detectCircularDependencies detects a two-module cycle', () => {
  const graph = {
    'userService.js': ['orderService.js'],
    'orderService.js': ['userService.js'],
    'paymentService.js': ['userService.js'],
    'logger.js': [],
  };
  assert.deepEqual(detectCircularDependencies(graph), [
    ['orderService.js', 'userService.js', 'orderService.js'],
  ]);
});

test('detectCircularDependencies detects a three-module cycle with its full path', () => {
  const graph = {
    'a.js': ['b.js'],
    'b.js': ['c.js'],
    'c.js': ['a.js'],
  };
  assert.deepEqual(detectCircularDependencies(graph), [['a.js', 'b.js', 'c.js', 'a.js']]);
});

test('detectCircularDependencies reports multiple independent cycles', () => {
  const graph = {
    'a.js': ['b.js'],
    'b.js': ['a.js'],
    'x.js': ['y.js'],
    'y.js': ['x.js'],
  };
  assert.deepEqual(detectCircularDependencies(graph), [
    ['a.js', 'b.js', 'a.js'],
    ['x.js', 'y.js', 'x.js'],
  ]);
});

test('detectCircularDependencies ignores disconnected modules without cycles', () => {
  const graph = {
    'a.js': ['b.js'],
    'b.js': [],
    'lonely.js': [],
    'other.js': ['lonely.js'],
  };
  assert.deepEqual(detectCircularDependencies(graph), []);
});

test('detectCircularDependencies ignores dependencies on modules missing from the graph', () => {
  const graph = {
    'a.js': ['missing.js', 'b.js'],
    'b.js': ['a.js', 'ghost.js'],
  };
  assert.deepEqual(detectCircularDependencies(graph), [['a.js', 'b.js', 'a.js']]);
});

test('detectCircularDependencies treats duplicate dependency entries as one edge', () => {
  const graph = {
    'a.js': ['b.js', 'b.js', 'b.js'],
    'b.js': ['a.js', 'a.js'],
  };
  assert.deepEqual(detectCircularDependencies(graph), [['a.js', 'b.js', 'a.js']]);
});

test('detectCircularDependencies reports every cycle through a node in multiple cycles once', () => {
  const graph = {
    'hub.js': ['a.js', 'b.js'],
    'a.js': ['hub.js'],
    'b.js': ['hub.js'],
  };
  assert.deepEqual(detectCircularDependencies(graph), [
    ['a.js', 'hub.js', 'a.js'],
    ['b.js', 'hub.js', 'b.js'],
  ]);
});

test('detectCircularDependencies reports each cycle once regardless of key order', () => {
  const forward = {
    'a.js': ['b.js'],
    'b.js': ['c.js'],
    'c.js': ['a.js'],
  };
  const reversed = {
    'c.js': ['a.js'],
    'b.js': ['c.js'],
    'a.js': ['b.js'],
  };
  assert.deepEqual(detectCircularDependencies(forward), detectCircularDependencies(reversed));
});

test('detectCircularDependencies handles a large acyclic chain', () => {
  const graph = {};
  for (let i = 0; i < 2000; i += 1) {
    graph[`m${i}.js`] = i < 1999 ? [`m${i + 1}.js`] : [];
  }
  assert.deepEqual(detectCircularDependencies(graph), []);
});

test('detectCircularDependencies finds a single cycle in a large graph', () => {
  const graph = {};
  for (let i = 0; i < 1000; i += 1) {
    graph[`m${String(i).padStart(4, '0')}.js`] = [`m${String((i + 1) % 1000).padStart(4, '0')}.js`];
  }
  const cycles = detectCircularDependencies(graph);
  assert.equal(cycles.length, 1);
  assert.equal(cycles[0].length, 1001);
  assert.equal(cycles[0][0], cycles[0][1000]);
});

test('detectCircularDependencies does not mutate the input graph', () => {
  const graph = {
    'a.js': ['b.js', 'b.js'],
    'b.js': ['a.js', 'missing.js'],
  };
  const snapshot = JSON.stringify(graph);
  detectCircularDependencies(graph);
  assert.equal(JSON.stringify(graph), snapshot);
});

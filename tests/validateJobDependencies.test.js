"use strict";

const test = require('node:test');
const assert = require('node:assert/strict');

const validateJobDependencies = require('../utils/validateJobDependencies');

const types = (result) => result.issues.map((issue) => issue.type);

test('accepts an empty workflow', () => {
  assert.deepEqual(validateJobDependencies([]), { valid: true, issues: [] });
});

test('accepts a single job without dependencies', () => {
  assert.deepEqual(validateJobDependencies([{ id: 'order' }]), { valid: true, issues: [] });
});

test('accepts a valid chain and a job with multiple valid dependencies', () => {
  const result = validateJobDependencies([
    { id: 'order', dependsOn: [] },
    { id: 'invoice', dependsOn: ['order'] },
    { id: 'receipt', dependsOn: ['invoice', 'order'] },
  ]);
  assert.equal(result.valid, true);
  assert.deepEqual(result.issues, []);
});

test('accepts a workflow of many independent jobs', () => {
  const jobs = Array.from({ length: 500 }, (_, i) => ({ id: `job-${i}`, dependsOn: [] }));
  assert.equal(validateJobDependencies(jobs).valid, true);
});

test('reports a missing dependency with the affected job', () => {
  const result = validateJobDependencies([{ id: 'invoice', dependsOn: ['order'] }]);
  assert.equal(result.valid, false);
  assert.deepEqual(result.issues, [
    {
      type: 'missing_dependency',
      message: 'Job "invoice" depends on "order", which does not exist',
      jobIds: ['invoice'],
      dependency: 'order',
      index: 0,
    },
  ]);
});

test('reports duplicate job ids', () => {
  const result = validateJobDependencies([{ id: 'a' }, { id: 'a' }, { id: 'b' }]);
  assert.equal(result.valid, false);
  assert.deepEqual(types(result), ['duplicate_job_id']);
  assert.deepEqual(result.issues[0].jobIds, ['a']);
});

test('reports a self-dependency and does not also report it as a cycle', () => {
  const result = validateJobDependencies([{ id: 'loop', dependsOn: ['loop'] }]);
  assert.deepEqual(types(result), ['self_dependency']);
  assert.deepEqual(result.issues[0].jobIds, ['loop']);
});

test('detects a circular dependency between two jobs', () => {
  const result = validateJobDependencies([
    { id: 'x', dependsOn: ['y'] },
    { id: 'y', dependsOn: ['x'] },
  ]);
  assert.deepEqual(types(result), ['circular_dependency']);
  assert.deepEqual(result.issues[0].jobIds, ['x', 'y']);
});

test('detects a circular dependency across several jobs', () => {
  const result = validateJobDependencies([
    { id: 'job-a', dependsOn: ['job-b'] },
    { id: 'job-b', dependsOn: ['job-c'] },
    { id: 'job-c', dependsOn: ['job-a'] },
  ]);
  assert.deepEqual(types(result), ['circular_dependency']);
  assert.deepEqual(result.issues[0].jobIds, ['job-a', 'job-b', 'job-c']);
});

test('reports each independent circular chain separately', () => {
  const result = validateJobDependencies([
    { id: 'a1', dependsOn: ['a2'] },
    { id: 'a2', dependsOn: ['a1'] },
    { id: 'ok' },
    { id: 'b1', dependsOn: ['b2'] },
    { id: 'b2', dependsOn: ['b3'] },
    { id: 'b3', dependsOn: ['b1'] },
  ]);
  assert.deepEqual(types(result), ['circular_dependency', 'circular_dependency']);
  assert.deepEqual(result.issues[0].jobIds, ['a1', 'a2']);
  assert.deepEqual(result.issues[1].jobIds, ['b1', 'b2', 'b3']);
});

test('reports several independent problems in one pass', () => {
  const result = validateJobDependencies([
    { id: 'dup' },
    { id: 'dup' },
    { id: 'self', dependsOn: ['self'] },
    { id: 'orphan', dependsOn: ['ghost'] },
  ]);
  assert.deepEqual(types(result).sort(), [
    'duplicate_job_id',
    'missing_dependency',
    'self_dependency',
  ]);
});

test('reports invalid job objects and bad dependsOn values', () => {
  const result = validateJobDependencies([
    null,
    'job',
    { id: '' },
    { id: 42 },
    { id: 'bad-list', dependsOn: 'other' },
    { id: 'bad-entry', dependsOn: [7] },
  ]);
  assert.equal(result.valid, false);
  assert.deepEqual(types(result), [
    'invalid_job',
    'invalid_job',
    'invalid_job',
    'invalid_job',
    'invalid_job',
    'invalid_job',
  ]);
});

test('reports a non-array input as invalid_job', () => {
  const result = validateJobDependencies({ id: 'a' });
  assert.deepEqual(types(result), ['invalid_job']);
});

test('does not modify the input', () => {
  const jobs = [
    { id: 'a', dependsOn: ['b'] },
    { id: 'b', dependsOn: ['a'] },
  ];
  const snapshot = JSON.parse(JSON.stringify(jobs));
  validateJobDependencies(jobs);
  assert.deepEqual(jobs, snapshot);
});

test('handles a very long dependency chain without overflowing the stack', () => {
  const length = 20000;
  const jobs = Array.from({ length }, (_, i) => ({
    id: `step-${i}`,
    dependsOn: i < length - 1 ? [`step-${i + 1}`] : [],
  }));
  assert.equal(validateJobDependencies(jobs).valid, true);
});

test('reports a very long circular chain as one cycle', () => {
  const length = 20000;
  const jobs = Array.from({ length }, (_, i) => ({
    id: `step-${i}`,
    dependsOn: [`step-${(i + 1) % length}`],
  }));
  const result = validateJobDependencies(jobs);
  assert.deepEqual(types(result), ['circular_dependency']);
  assert.equal(result.issues[0].jobIds.length, length);
});

const test = require('node:test');
const assert = require('node:assert/strict');

const updateWithVersion = require('../utils/updateWithVersion.js');

test('updateWithVersion applies updates and increments the version when versions match', () => {
  const user = { id: 1, name: 'Old Name', version: 4 };

  const result = updateWithVersion({
    record: user,
    expectedVersion: 4,
    updates: { name: 'Updated Name' }
  });

  assert.equal(result.success, true);
  assert.equal(result.version, 5);
  assert.deepEqual(result.record, { id: 1, name: 'Updated Name', version: 5 });
  assert.deepEqual(user, { id: 1, name: 'Old Name', version: 4 });
});

test('updateWithVersion returns a VERSION_CONFLICT and leaves the record unchanged on mismatch', () => {
  const user = { name: 'Old Name', version: 5 };

  const result = updateWithVersion({
    record: user,
    expectedVersion: 4,
    updates: { name: 'Other Name' }
  });

  assert.equal(result.success, false);
  assert.equal(result.error, 'VERSION_CONFLICT');
  assert.equal(result.currentVersion, 5);
  assert.equal(result.expectedVersion, 4);
  assert.deepEqual(user, { name: 'Old Name', version: 5 });
});

test('updateWithVersion rejects an expected version that is ahead of the current version', () => {
  const result = updateWithVersion({
    record: { name: 'A', version: 2 },
    expectedVersion: 3,
    updates: { name: 'B' }
  });

  assert.equal(result.success, false);
  assert.equal(result.error, 'EXPECTED_VERSION_AHEAD');
});

test('updateWithVersion supports a custom version field name', () => {
  const doc = { title: 'Draft', rev: 2 };

  const result = updateWithVersion({
    record: doc,
    expectedVersion: 2,
    updates: { title: 'Final' },
    versionField: 'rev'
  });

  assert.equal(result.success, true);
  assert.deepEqual(result.record, { title: 'Final', rev: 3 });
  assert.deepEqual(doc, { title: 'Draft', rev: 2 });
});

test('updateWithVersion reports a missing version field', () => {
  const result = updateWithVersion({
    record: { name: 'A' },
    expectedVersion: 0,
    updates: { name: 'B' }
  });

  assert.equal(result.success, false);
  assert.equal(result.error, 'MISSING_VERSION');
});

test('updateWithVersion rejects negative and non-integer versions', () => {
  const badRecords = [
    { name: 'A', version: -1 },
    { name: 'A', version: 1.5 },
    { name: 'A', version: '2' }
  ];

  for (const record of badRecords) {
    const result = updateWithVersion({ record, expectedVersion: 1, updates: { name: 'B' } });
    assert.equal(result.error, 'INVALID_VERSION');
  }

  const badExpected = updateWithVersion({
    record: { name: 'A', version: 1 },
    expectedVersion: -1,
    updates: { name: 'B' }
  });
  assert.equal(badExpected.error, 'INVALID_VERSION');
});

test('updateWithVersion rejects empty, invalid, or version-changing update payloads', () => {
  const record = { name: 'A', version: 1 };

  assert.equal(
    updateWithVersion({ record, expectedVersion: 1, updates: {} }).error,
    'INVALID_UPDATES'
  );
  assert.equal(
    updateWithVersion({ record, expectedVersion: 1, updates: null }).error,
    'INVALID_UPDATES'
  );
  assert.equal(
    updateWithVersion({ record, expectedVersion: 1, updates: ['x'] }).error,
    'INVALID_UPDATES'
  );
  assert.equal(
    updateWithVersion({ record, expectedVersion: 1, updates: { version: 9 } }).error,
    'VERSION_FIELD_UPDATE'
  );
});

test('updateWithVersion returns a deep copy so nested changes do not touch the original', () => {
  const user = { id: 1, profile: { city: 'Lahore' }, tags: ['a'], version: 1 };
  const updates = { tags: ['b'] };

  const result = updateWithVersion({ record: user, expectedVersion: 1, updates });

  result.record.profile.city = 'Karachi';
  result.record.tags.push('c');
  updates.tags.push('d');

  assert.deepEqual(user, { id: 1, profile: { city: 'Lahore' }, tags: ['a'], version: 1 });
  assert.deepEqual(result.record.tags, ['b', 'c']);
});

test('updateWithVersion lets only one of several attempts with the same expected version succeed', () => {
  let stored = { name: 'A', version: 1 };
  const attempts = [
    { name: 'B' },
    { name: 'C' },
    { name: 'D' }
  ];

  const results = attempts.map((updates) => {
    const result = updateWithVersion({ record: stored, expectedVersion: 1, updates });
    if (result.success) {
      stored = result.record;
    }
    return result;
  });

  assert.equal(results[0].success, true);
  assert.equal(results[1].success, false);
  assert.equal(results[1].error, 'VERSION_CONFLICT');
  assert.equal(results[1].currentVersion, 2);
  assert.equal(results[2].error, 'VERSION_CONFLICT');
  assert.deepEqual(stored, { name: 'B', version: 2 });
});

test('updateWithVersion rejects an invalid version field name', () => {
  const record = { name: 'A', version: 1 };

  assert.equal(
    updateWithVersion({ record, expectedVersion: 1, updates: { name: 'B' }, versionField: '' }).error,
    'INVALID_VERSION_FIELD'
  );
  assert.equal(
    updateWithVersion({ record, expectedVersion: 1, updates: { name: 'B' }, versionField: 5 }).error,
    'INVALID_VERSION_FIELD'
  );
});

test('updateWithVersion rejects invalid records', () => {
  assert.equal(
    updateWithVersion({ record: null, expectedVersion: 1, updates: { a: 1 } }).error,
    'INVALID_RECORD'
  );
});

const updateWithVersion = require('../utils/updateWithVersion');

// Simulates a stored account record. A real application would read and write
// this from its database.
let storedUser = { id: 1, name: 'Old Name', version: 4 };

// Two edits that were both based on version 4 (for example, two browser tabs).
const tabOneEdit = { name: 'Name From Tab One' };
const tabTwoEdit = { name: 'Name From Tab Two' };

const first = updateWithVersion({
  record: storedUser,
  expectedVersion: 4,
  updates: tabOneEdit
});
console.log(first.success, first.version); // true 5

if (first.success) {
  storedUser = first.record;
}

const second = updateWithVersion({
  record: storedUser,
  expectedVersion: 4,
  updates: tabTwoEdit
});
console.log(second.success, second.error); // false 'VERSION_CONFLICT'
console.log(second.currentVersion, second.expectedVersion); // 5 4

// In production, enforce the same check in the database as well, for example:
//   UPDATE users SET name = $1, version = version + 1
//   WHERE id = $2 AND version = $3;
// If zero rows are updated, report a conflict to the caller.

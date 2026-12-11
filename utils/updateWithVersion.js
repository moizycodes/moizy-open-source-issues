/**
 * Optimistic concurrency control helper based on a version number.
 *
 * Checks that a record still has the version the caller originally read,
 * then returns a NEW record with the updates applied and the version
 * incremented by exactly one. The input record and updates are never mutated,
 * and nested plain objects/arrays in the result are copies, not shared references.
 *
 * This is a pure in-memory check. It does NOT make an update safe across
 * multiple server processes on its own. Applications must enforce the same
 * check atomically in the database, for example with a conditional update:
 *
 *   UPDATE users SET name = $1, version = version + 1
 *   WHERE id = $2 AND version = $3;   -- $3 is the expectedVersion
 *
 * If zero rows are affected, a concurrent update won and the caller should
 * report a conflict. Automatic conflict resolution and retries are out of scope.
 *
 * @param {object} options
 * @param {object} options.record - The record as it was last read (must be a non-null object).
 * @param {number} options.expectedVersion - The version the caller based its edit on.
 * @param {object} options.updates - Fields to change. Must be a non-empty plain object
 *   and must not contain the version field.
 * @param {string} [options.versionField='version'] - Name of the version property on the record.
 * @returns {{
 *   success: boolean,
 *   record: object,
 *   version?: number,
 *   error?: string,
 *   message?: string,
 *   currentVersion?: *,
 *   expectedVersion?: *
 * }} On success: `{ success: true, record, version }` where `record` is a new object.
 *   On failure: `{ success: false, error, message, record }` where `record` is the
 *   untouched original. `error` is one of:
 *   - 'INVALID_RECORD'          record is not a non-null object
 *   - 'INVALID_VERSION_FIELD'   versionField is not a non-empty string
 *   - 'MISSING_VERSION'         record has no version value
 *   - 'INVALID_VERSION'         current or expected version is not a non-negative integer
 *   - 'EXPECTED_VERSION_AHEAD'  expectedVersion is greater than the current version
 *   - 'VERSION_CONFLICT'        versions differ; the record changed since it was read
 *   - 'INVALID_UPDATES'         updates is missing, empty, or not a plain object
 *   - 'VERSION_FIELD_UPDATE'    updates tries to set the version field directly
 *
 * @example
 * const user = { id: 1, name: 'Old Name', version: 4 };
 *
 * const ok = updateWithVersion({
 *   record: user,
 *   expectedVersion: 4,
 *   updates: { name: 'Updated Name' }
 * });
 * // ok.success === true, ok.record.version === 5, user is unchanged
 *
 * const conflict = updateWithVersion({
 *   record: { ...user, version: 5 },
 *   expectedVersion: 4,
 *   updates: { name: 'Another Name' }
 * });
 * // conflict.success === false, conflict.error === 'VERSION_CONFLICT'
 *
 * @example <caption>Custom version field name</caption>
 * const doc = { title: 'Draft', rev: 2 };
 * updateWithVersion({
 *   record: doc,
 *   expectedVersion: 2,
 *   updates: { title: 'Final' },
 *   versionField: 'rev'
 * }).record; // { title: 'Final', rev: 3 }
 */
function updateWithVersion({
  record,
  expectedVersion,
  updates,
  versionField = 'version'
} = {}) {
  const fail = (error, message, extra = {}) => ({
    success: false,
    error,
    message,
    record,
    ...extra
  });

  if (typeof versionField !== 'string' || versionField.length === 0) {
    return fail('INVALID_VERSION_FIELD', 'versionField must be a non-empty string');
  }

  if (record === null || typeof record !== 'object' || Array.isArray(record)) {
    return fail('INVALID_RECORD', 'record must be a non-null object');
  }

  const currentVersion = record[versionField];

  if (currentVersion === undefined || currentVersion === null) {
    return fail('MISSING_VERSION', `record has no "${versionField}" value`);
  }

  if (!isValidVersion(currentVersion)) {
    return fail(
      'INVALID_VERSION',
      'current version must be a non-negative integer',
      { currentVersion }
    );
  }

  if (!isValidVersion(expectedVersion)) {
    return fail(
      'INVALID_VERSION',
      'expected version must be a non-negative integer',
      { currentVersion, expectedVersion }
    );
  }

  if (expectedVersion > currentVersion) {
    return fail(
      'EXPECTED_VERSION_AHEAD',
      'expected version is greater than the current version',
      { currentVersion, expectedVersion }
    );
  }

  if (expectedVersion !== currentVersion) {
    return fail(
      'VERSION_CONFLICT',
      `record was changed: expected version ${expectedVersion}, current version ${currentVersion}`,
      { currentVersion, expectedVersion }
    );
  }

  if (
    updates === null ||
    typeof updates !== 'object' ||
    Array.isArray(updates) ||
    Object.keys(updates).length === 0
  ) {
    return fail('INVALID_UPDATES', 'updates must be a non-empty object', { currentVersion, expectedVersion });
  }

  if (Object.prototype.hasOwnProperty.call(updates, versionField)) {
    return fail(
      'VERSION_FIELD_UPDATE',
      `updates must not set the version field "${versionField}" directly`,
      { currentVersion, expectedVersion }
    );
  }

  const nextVersion = currentVersion + 1;
  // Copy nested values too, so mutating the returned record cannot change the original.
  const nextRecord = {
    ...cloneDeep(record),
    ...cloneDeep(updates),
    [versionField]: nextVersion
  };

  return {
    success: true,
    record: nextRecord,
    version: nextVersion
  };
}

/**
 * Checks that a value is a non-negative safe integer.
 *
 * @param {*} value
 * @returns {boolean}
 */
function isValidVersion(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

/**
 * Deep-copies plain objects, arrays and Dates. Other values (functions, class
 * instances, primitives) are returned as-is.
 *
 * @param {*} value
 * @returns {*}
 */
function cloneDeep(value) {
  if (value instanceof Date) {
    return new Date(value.getTime());
  }
  if (Array.isArray(value)) {
    return value.map(cloneDeep);
  }
  if (value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const copy = {};
    for (const key of Object.keys(value)) {
      copy[key] = cloneDeep(value[key]);
    }
    return copy;
  }
  return value;
}

module.exports = updateWithVersion;

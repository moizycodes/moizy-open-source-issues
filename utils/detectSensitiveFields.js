/**
 * Default field names treated as sensitive. Matching is case-insensitive and
 * exact: a key matches only when its whole name equals one of these entries.
 */
const DEFAULT_SENSITIVE_FIELDS = [
  'password',
  'passwordHash',
  'accessToken',
  'refreshToken',
  'resetToken',
  'secret',
  'privateKey'
];

const RULE_SENSITIVE_FIELD = 'sensitive_field';

/**
 * Scans an API response for object keys whose names match sensitive-field rules
 * and reports where they appear. This is a detect-and-report utility: it never
 * deletes, redacts, or mutates the input, and findings never include values.
 *
 * Limitations: detection is based only on field names. A field called
 * `tokenCount` is not flagged, and a sensitive value stored under an innocent
 * name (for example `data: "hunter2"`) is not detected. Treat results as hints
 * for review, not as a guarantee that a response is safe.
 *
 * Path format: a JSONPath-like string rooted at `$`. Object keys use dot notation
 * when they are valid identifiers (`$.user.passwordHash`), otherwise bracket
 * notation with a JSON-quoted key (`$["content-type"]`). Array elements use an
 * index (`$.users[0].passwordHash`).
 *
 * Output is deterministic: findings are listed in depth-first order, following
 * the key order of each object and the index order of each array.
 *
 * @param {*} response - The value to inspect (typically a parsed API response).
 * @param {Object} [options]
 * @param {string[]} [options.fields=[]] - Additional sensitive field names.
 * @param {boolean} [options.includeDefaults=true] - Set to false to use only `fields`.
 * @returns {{safe: boolean, findings: Array<{path: string, field: string, rule: string}>}}
 *   `safe` is true when there are no findings. Each finding holds the full
 *   `path`, the matched key as written in the data (`field`), and the `rule`
 *   name (`'sensitive_field'`).
 */
function detectSensitiveFields(response, options = {}) {
  const config = options && typeof options === 'object' ? options : {};
  const customFields = Array.isArray(config.fields) ? config.fields : [];
  const includeDefaults = config.includeDefaults !== false;

  const rules = new Set();
  const allFields = includeDefaults
    ? DEFAULT_SENSITIVE_FIELDS.concat(customFields)
    : customFields;

  for (const name of allFields) {
    if (typeof name === 'string') {
      rules.add(name.toLowerCase());
    }
  }

  const findings = [];
  collectFindings(response, '$', rules, findings, new Set());

  return {
    safe: findings.length === 0,
    findings
  };
}

/**
 * Recursively walks objects and arrays, recording findings for matching keys.
 * `ancestors` tracks the objects on the current path so circular references
 * are skipped instead of recursing forever.
 *
 * @param {*} value
 * @param {string} path
 * @param {Set<string>} rules - Lowercased sensitive field names.
 * @param {Array<{path: string, field: string, rule: string}>} findings
 * @param {Set<object>} ancestors
 */
function collectFindings(value, path, rules, findings, ancestors) {
  if (value === null || typeof value !== 'object') {
    return;
  }

  if (ancestors.has(value)) {
    return;
  }

  ancestors.add(value);

  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      collectFindings(item, `${path}[${index}]`, rules, findings, ancestors);
    });
  } else {
    for (const key of Object.keys(value)) {
      const childPath = appendKey(path, key);

      if (rules.has(key.toLowerCase())) {
        findings.push({
          path: childPath,
          field: key,
          rule: RULE_SENSITIVE_FIELD
        });
      }

      collectFindings(value[key], childPath, rules, findings, ancestors);
    }
  }

  ancestors.delete(value);
}

/**
 * Appends an object key to a path using dot or bracket notation.
 *
 * @param {string} path
 * @param {string} key
 * @returns {string}
 */
function appendKey(path, key) {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key)
    ? `${path}.${key}`
    : `${path}[${JSON.stringify(key)}]`;
}

module.exports = detectSensitiveFields;

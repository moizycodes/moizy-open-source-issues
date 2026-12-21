/**
 * analyzeQueryPerformance
 *
 * Framework-independent analyzer for database query execution records that the
 * caller has already recorded. It classifies each valid record as "normal",
 * "slow", or "critical" by comparing its duration with two thresholds, and it
 * summarizes the dataset. It does not execute queries, connect to a database,
 * or depend on any ORM or driver.
 *
 * Query record shape: { queryId, durationMs, timestamp? }
 *   - queryId: non-empty string.
 *   - durationMs: finite number, zero or greater (milliseconds).
 *   - Extra properties (such as timestamp) are ignored and not copied.
 *
 * Options (all optional):
 *   - warningThresholdMs: finite number >= 0. Default 200.
 *   - criticalThresholdMs: finite number >= 0. Default 1000.
 *   - criticalThresholdMs must be greater than warningThresholdMs.
 *
 * Classification (durationMs compared with the thresholds):
 *   - durationMs >= criticalThresholdMs  -> "critical"
 *   - durationMs >= warningThresholdMs   -> "slow"
 *   - otherwise                          -> "normal"
 *
 * Invalid records are not thrown on. They are listed in `invalid` with a
 * `type` and excluded from classification and from the summary. A record
 * whose queryId was already seen earlier in the array is reported as
 * "duplicate_query_id" (the first occurrence is kept).
 *
 * Usage:
 *   const result = analyzeQueryPerformance(
 *     [
 *       { queryId: "query-1", durationMs: 45, timestamp: 1000 },
 *       { queryId: "query-2", durationMs: 350, timestamp: 2000 },
 *       { queryId: "query-3", durationMs: 1200, timestamp: 3000 },
 *     ],
 *     { warningThresholdMs: 200, criticalThresholdMs: 1000 }
 *   );
 *   // result.summary.normal === 1, .slow === 1, .critical === 1
 *   // result.flagged -> [{ index: 1, queryId: "query-2", durationMs: 350, classification: "slow" }, ...]
 *
 * @param {Array<object>} queries - Query execution records.
 * @param {object} [options] - Threshold options described above.
 * @returns {{
 *   summary: {
 *     total: number, normal: number, slow: number, critical: number,
 *     averageDurationMs: number|null, maxDurationMs: number|null,
 *     invalid: number
 *   },
 *   classified: Array<{index: number, queryId: string, durationMs: number, classification: string}>,
 *   flagged: Array<{index: number, queryId: string, durationMs: number, classification: string}>,
 *   invalid: Array<{index: number, type: string}>
 * }}
 * @throws {TypeError} If `queries` is not an array or an option is not a finite number.
 * @throws {RangeError} If a threshold is negative or criticalThresholdMs <= warningThresholdMs.
 *
 * Invalid `type` values: "not_an_object", "missing_query_id", "invalid_query_id",
 * "missing_duration", "invalid_duration", "duplicate_query_id".
 * `averageDurationMs` and `maxDurationMs` are null when no valid records exist.
 * Average and max use only valid, analyzed records.
 */

const DEFAULT_WARNING_THRESHOLD_MS = 200;
const DEFAULT_CRITICAL_THRESHOLD_MS = 1000;

function resolveThresholds(options) {
  const opts = options === undefined || options === null ? {} : options;
  if (typeof opts !== "object") {
    throw new TypeError("options must be an object");
  }

  const warning = opts.warningThresholdMs === undefined ? DEFAULT_WARNING_THRESHOLD_MS : opts.warningThresholdMs;
  const critical = opts.criticalThresholdMs === undefined ? DEFAULT_CRITICAL_THRESHOLD_MS : opts.criticalThresholdMs;

  if (typeof warning !== "number" || !Number.isFinite(warning)) {
    throw new TypeError("warningThresholdMs must be a finite number");
  }
  if (typeof critical !== "number" || !Number.isFinite(critical)) {
    throw new TypeError("criticalThresholdMs must be a finite number");
  }
  if (warning < 0 || critical < 0) {
    throw new RangeError("thresholds must not be negative");
  }
  if (critical <= warning) {
    throw new RangeError("criticalThresholdMs must be greater than warningThresholdMs");
  }

  return { warning, critical };
}

function validateRecord(record) {
  if (record === null || typeof record !== "object" || Array.isArray(record)) {
    return "not_an_object";
  }
  if (!("queryId" in record) || record.queryId === undefined || record.queryId === null) {
    return "missing_query_id";
  }
  if (typeof record.queryId !== "string" || record.queryId.trim() === "") {
    return "invalid_query_id";
  }
  if (!("durationMs" in record) || record.durationMs === undefined || record.durationMs === null) {
    return "missing_duration";
  }
  if (typeof record.durationMs !== "number" || !Number.isFinite(record.durationMs) || record.durationMs < 0) {
    return "invalid_duration";
  }
  return null;
}

function analyzeQueryPerformance(queries, options) {
  if (!Array.isArray(queries)) {
    throw new TypeError("queries must be an array");
  }

  const { warning, critical } = resolveThresholds(options);

  const summary = {
    total: 0,
    normal: 0,
    slow: 0,
    critical: 0,
    averageDurationMs: null,
    maxDurationMs: null,
    invalid: 0,
  };
  const classified = [];
  const flagged = [];
  const invalid = [];
  const seenIds = new Set();
  let totalDuration = 0;
  let maxDuration = null;

  for (let index = 0; index < queries.length; index++) {
    const record = queries[index];
    const problem = validateRecord(record);

    if (problem === null && seenIds.has(record.queryId)) {
      invalid.push({ index, type: "duplicate_query_id" });
      continue;
    }
    if (problem !== null) {
      invalid.push({ index, type: problem });
      continue;
    }

    seenIds.add(record.queryId);
    const durationMs = record.durationMs;
    let classification = "normal";
    if (durationMs >= critical) {
      classification = "critical";
    } else if (durationMs >= warning) {
      classification = "slow";
    }

    const entry = { index, queryId: record.queryId, durationMs, classification };
    classified.push(entry);
    if (classification !== "normal") {
      flagged.push(entry);
    }

    summary.total++;
    summary[classification]++;
    totalDuration += durationMs;
    if (maxDuration === null || durationMs > maxDuration) {
      maxDuration = durationMs;
    }
  }

  summary.invalid = invalid.length;
  if (summary.total > 0) {
    summary.averageDurationMs = totalDuration / summary.total;
    summary.maxDurationMs = maxDuration;
  }

  return { summary, classified, flagged, invalid };
}

module.exports = { analyzeQueryPerformance };

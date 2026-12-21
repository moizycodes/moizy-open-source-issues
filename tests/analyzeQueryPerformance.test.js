const { describe, test } = require("node:test");
const assert = require("node:assert/strict");

const { analyzeQueryPerformance } = require("../utils/analyzeQueryPerformance");

const q = (queryId, durationMs) => ({ queryId, durationMs });
const opts = { warningThresholdMs: 200, criticalThresholdMs: 1000 };

describe("analyzeQueryPerformance", () => {
  test("classifies queries as normal, slow, or critical", () => {
    const result = analyzeQueryPerformance(
      [q("users-query", 50), q("orders-query", 400), q("reports-query", 1500)],
      opts
    );
    assert.deepEqual(
      result.classified.map((c) => c.classification),
      ["normal", "slow", "critical"]
    );
  });

  test("treats thresholds as inclusive lower bounds", () => {
    const result = analyzeQueryPerformance([q("a", 200), q("b", 1000), q("c", 199.99)], opts);
    assert.deepEqual(
      result.classified.map((c) => c.classification),
      ["slow", "critical", "normal"]
    );
  });

  test("summary counts, average, and max match the classified records", () => {
    const result = analyzeQueryPerformance(
      [q("a", 100), q("b", 300), q("c", 1200), q("d", 1000)],
      opts
    );
    assert.equal(result.summary.total, 4);
    assert.equal(result.summary.normal, 1);
    assert.equal(result.summary.slow, 1);
    assert.equal(result.summary.critical, 2);
    assert.equal(result.summary.averageDurationMs, (100 + 300 + 1200 + 1000) / 4);
    assert.equal(result.summary.maxDurationMs, 1200);
    assert.equal(result.summary.invalid, 0);
  });

  test("flagged lists only slow and critical records", () => {
    const result = analyzeQueryPerformance([q("a", 10), q("b", 500), q("c", 2000)], opts);
    assert.deepEqual(
      result.flagged.map((f) => f.queryId),
      ["b", "c"]
    );
    assert.equal(result.flagged[0].index, 1);
  });

  test("uses default thresholds of 200 and 1000 ms when options are omitted", () => {
    const result = analyzeQueryPerformance([q("a", 199), q("b", 200), q("c", 1000)]);
    assert.deepEqual(
      result.classified.map((c) => c.classification),
      ["normal", "slow", "critical"]
    );
  });

  test("honours custom thresholds", () => {
    const result = analyzeQueryPerformance([q("a", 50)], { warningThresholdMs: 10, criticalThresholdMs: 40 });
    assert.equal(result.classified[0].classification, "critical");
  });

  test("returns an empty, well-formed result for an empty array", () => {
    assert.deepEqual(analyzeQueryPerformance([], opts), {
      summary: {
        total: 0,
        normal: 0,
        slow: 0,
        critical: 0,
        averageDurationMs: null,
        maxDurationMs: null,
        invalid: 0,
      },
      classified: [],
      flagged: [],
      invalid: [],
    });
  });

  test("reports a dataset of only normal queries with no flagged entries", () => {
    const result = analyzeQueryPerformance([q("a", 1), q("b", 2)], opts);
    assert.equal(result.summary.normal, 2);
    assert.deepEqual(result.flagged, []);
  });

  test("throws a TypeError for non-array input", () => {
    assert.throws(() => analyzeQueryPerformance({}, opts), TypeError);
    assert.throws(() => analyzeQueryPerformance("abc", opts), TypeError);
  });

  test("reports invalid records without throwing and excludes them from the summary", () => {
    const result = analyzeQueryPerformance(
      [
        q("ok", 50),
        null,
        "not-a-record",
        { durationMs: 10 },
        { queryId: "", durationMs: 10 },
        { queryId: "no-duration" },
        q("negative", -1),
        q("nan", NaN),
        q("infinite", Infinity),
        { queryId: "string-duration", durationMs: "100" },
      ],
      opts
    );
    assert.deepEqual(result.invalid.map((i) => i.type), [
      "not_an_object",
      "not_an_object",
      "missing_query_id",
      "invalid_query_id",
      "missing_duration",
      "invalid_duration",
      "invalid_duration",
      "invalid_duration",
      "invalid_duration",
    ]);
    assert.equal(result.summary.total, 1);
    assert.equal(result.summary.invalid, 9);
  });

  test("accepts zero and fractional durations", () => {
    const result = analyzeQueryPerformance([q("zero", 0), q("frac", 199.5)], opts);
    assert.equal(result.summary.normal, 2);
    assert.equal(result.summary.maxDurationMs, 199.5);
  });

  test("reports duplicate query ids and keeps the first occurrence", () => {
    const result = analyzeQueryPerformance([q("dup", 50), q("dup", 1500)], opts);
    assert.deepEqual(result.invalid, [{ index: 1, type: "duplicate_query_id" }]);
    assert.equal(result.summary.total, 1);
    assert.equal(result.summary.critical, 0);
  });

  test("throws a RangeError when critical is not greater than warning", () => {
    assert.throws(
      () => analyzeQueryPerformance([], { warningThresholdMs: 500, criticalThresholdMs: 500 }),
      RangeError
    );
    assert.throws(
      () => analyzeQueryPerformance([], { warningThresholdMs: 900, criticalThresholdMs: 100 }),
      RangeError
    );
  });

  test("throws a TypeError for non-finite thresholds and a RangeError for negative ones", () => {
    assert.throws(() => analyzeQueryPerformance([], { warningThresholdMs: NaN }), TypeError);
    assert.throws(() => analyzeQueryPerformance([], { criticalThresholdMs: Infinity }), TypeError);
    assert.throws(() => analyzeQueryPerformance([], { warningThresholdMs: -1, criticalThresholdMs: 10 }), RangeError);
  });

  test("does not modify the input records", () => {
    const input = [q("a", 50), q("b", 1500)];
    const snapshot = JSON.parse(JSON.stringify(input));
    analyzeQueryPerformance(input, opts);
    assert.deepEqual(input, snapshot);
  });

  test("handles a very large dataset", () => {
    const input = Array.from({ length: 200000 }, (_, i) => q(`q-${i}`, i % 2000));
    const result = analyzeQueryPerformance(input, opts);
    assert.equal(result.summary.total, 200000);
    assert.equal(result.summary.maxDurationMs, 1999);
    assert.equal(result.summary.normal + result.summary.slow + result.summary.critical, 200000);
  });
});

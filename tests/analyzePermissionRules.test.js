const { describe, test } = require("node:test");
const assert = require("node:assert/strict");

const { analyzePermissionRules } = require("../utils/analyzePermissionRules");

const rule = (role, resource, action, effect) => ({ role, resource, action, effect });

describe("analyzePermissionRules", () => {
  test("returns no issues for an empty array", () => {
    assert.deepEqual(analyzePermissionRules([]), {
      hasIssues: false,
      duplicates: [],
      conflicts: [],
      invalid: [],
    });
  });

  test("throws TypeError for non-array input", () => {
    assert.throws(() => analyzePermissionRules({}), TypeError);
    assert.throws(() => analyzePermissionRules(null), TypeError);
  });

  test("reports no issues for independent permissions", () => {
    const r = analyzePermissionRules([
      rule("editor", "article", "delete", "deny"),
      rule("editor", "article", "edit", "allow"),
      rule("editor", "comment", "delete", "allow"),
    ]);
    assert.equal(r.hasIssues, false);
    assert.deepEqual(r.conflicts, []);
  });

  test("detects contradictory allow/deny rules", () => {
    const r = analyzePermissionRules([
      rule("editor", "article", "delete", "allow"),
      rule("editor", "article", "delete", "deny"),
    ]);
    assert.equal(r.hasIssues, true);
    assert.deepEqual(r.conflicts, [
      { indexes: [0, 1], role: "editor", resource: "article", action: "delete", effects: ["allow", "deny"] },
    ]);
    assert.deepEqual(r.duplicates, []);
  });

  test("detects exact duplicate rules and reports their indexes", () => {
    const r = analyzePermissionRules([
      rule("viewer", "article", "read", "allow"),
      rule("viewer", "report", "read", "allow"),
      rule("viewer", "article", "read", "allow"),
    ]);
    assert.deepEqual(r.duplicates, [
      { indexes: [0, 2], role: "viewer", resource: "article", action: "read", effect: "allow" },
    ]);
    assert.deepEqual(r.conflicts, []);
  });

  test("does not treat the same permission for different roles as a conflict", () => {
    const r = analyzePermissionRules([
      rule("editor", "article", "delete", "allow"),
      rule("admin", "article", "delete", "deny"),
    ]);
    assert.equal(r.hasIssues, false);
    assert.deepEqual(r.conflicts, []);
  });

  test("does not treat different actions for the same role and resource as a conflict", () => {
    const r = analyzePermissionRules([
      rule("editor", "article", "read", "allow"),
      rule("editor", "article", "delete", "deny"),
    ]);
    assert.equal(r.hasIssues, false);
  });

  test("reports multiple contradictory rules for one permission with all indexes", () => {
    const r = analyzePermissionRules([
      rule("editor", "article", "delete", "allow"),
      rule("editor", "article", "delete", "deny"),
      rule("editor", "article", "delete", "allow"),
    ]);
    assert.deepEqual(r.conflicts, [
      { indexes: [0, 1, 2], role: "editor", resource: "article", action: "delete", effects: ["allow", "deny"] },
    ]);
    assert.deepEqual(r.duplicates, [
      { indexes: [0, 2], role: "editor", resource: "article", action: "delete", effect: "allow" },
    ]);
  });

  test("ignores extra properties when matching", () => {
    const r = analyzePermissionRules([
      { ...rule("editor", "article", "delete", "allow"), note: "a" },
      { ...rule("editor", "article", "delete", "allow"), note: "b" },
    ]);
    assert.equal(r.duplicates.length, 1);
    assert.deepEqual(r.invalid, []);
  });

  test("reports missing and empty required fields with indexes", () => {
    const r = analyzePermissionRules([
      { resource: "article", action: "read", effect: "allow" },
      rule("  ", "article", "read", "allow"),
      rule("editor", "article", "read", "allow"),
    ]);
    assert.deepEqual(r.invalid, [
      { index: 0, type: "missing_field", field: "role" },
      { index: 1, type: "empty_field", field: "role" },
    ]);
    assert.equal(r.hasIssues, true);
  });

  test("reports unsupported effect values", () => {
    const r = analyzePermissionRules([rule("editor", "article", "read", "maybe")]);
    assert.deepEqual(r.invalid, [{ index: 0, type: "unsupported_effect", field: "effect" }]);
  });

  test("reports non-object entries and non-string fields", () => {
    const r = analyzePermissionRules([null, rule(42, "article", "read", "allow")]);
    assert.deepEqual(r.invalid, [
      { index: 0, type: "not_an_object", field: null },
      { index: 1, type: "invalid_field_type", field: "role" },
    ]);
  });

  test("excludes invalid rules from duplicate and conflict checks", () => {
    const r = analyzePermissionRules([
      rule("editor", "article", "delete", "allow"),
      rule("editor", "article", "delete", "bogus"),
    ]);
    assert.deepEqual(r.conflicts, []);
    assert.deepEqual(r.duplicates, []);
    assert.equal(r.invalid.length, 1);
  });

  test("reports several invalid rules in the same input", () => {
    const r = analyzePermissionRules([
      { effect: "allow" },
      rule("editor", "article", "read", "nope"),
      rule("editor", "article", "read", "allow"),
    ]);
    assert.deepEqual(r.invalid, [
      { index: 0, type: "missing_field", field: "role" },
      { index: 0, type: "missing_field", field: "resource" },
      { index: 0, type: "missing_field", field: "action" },
      { index: 1, type: "unsupported_effect", field: "effect" },
    ]);
  });

  test("reports holes in sparse arrays as not_an_object", () => {
    const sparse = new Array(3);
    sparse[1] = rule("editor", "article", "read", "allow");
    sparse[2] = rule("editor", "article", "read", "allow");
    const r = analyzePermissionRules(sparse);
    assert.deepEqual(r.invalid, [{ index: 0, type: "not_an_object", field: null }]);
    assert.equal(r.hasIssues, true);
    assert.deepEqual(r.duplicates, [
      { indexes: [1, 2], role: "editor", resource: "article", action: "read", effect: "allow" },
    ]);
  });

  test("does not modify the input array or its objects", () => {
    const input = [
      rule("editor", "article", "delete", "allow"),
      rule("editor", "article", "delete", "deny"),
    ];
    const snapshot = JSON.parse(JSON.stringify(input));
    analyzePermissionRules(input);
    assert.deepEqual(input, snapshot);
  });
});

/**
 * analyzePermissionRules
 *
 * Static analyzer for role-based permission rules supplied by the caller.
 * It reports duplicate rules, contradictory allow/deny rules for the same
 * permission, and invalid rule entries. It does not enforce authorization,
 * read a database, or inspect application files.
 *
 * Rule shape: { role, resource, action, effect }
 *   - role, resource, action: non-empty strings (whitespace-only counts as empty)
 *   - effect: "allow" or "deny"
 *
 * Matching rules:
 *   - A permission is identified by the exact (role, resource, action) triple.
 *     Comparison is case-sensitive and does not trim or normalize values.
 *   - Extra properties on a rule are ignored for matching and are not reported.
 *   - Duplicate: two or more valid rules with the same role, resource, action
 *     and effect.
 *   - Conflict: valid rules with the same role, resource, action whose effects
 *     differ (at least one "allow" and one "deny").
 *   - Invalid rules are reported and excluded from duplicate and conflict checks.
 *
 * Limitations:
 *   - Static analysis only. A reported conflict is a configuration risk to review,
 *     not a proof of a wrong authorization decision.
 *   - No wildcards, role inheritance, or resource hierarchies are considered.
 *   - Input is not modified.
 *
 * @param {Array<object>} rules - The permission rules to analyze.
 * @returns {{
 *   hasIssues: boolean,
 *   duplicates: Array<{indexes: number[], role: string, resource: string, action: string, effect: string}>,
 *   conflicts: Array<{indexes: number[], role: string, resource: string, action: string, effects: string[]}>,
 *   invalid: Array<{index: number, type: string, field: string|null}>
 * }}
 * @throws {TypeError} If `rules` is not an array.
 *
 * Invalid `type` values: "not_an_object", "missing_field", "empty_field",
 * "invalid_field_type", "unsupported_effect".
 *
 * @example
 * analyzePermissionRules([
 *   { role: "editor", resource: "article", action: "delete", effect: "allow" },
 *   { role: "editor", resource: "article", action: "delete", effect: "deny" },
 * ]);
 * // {
 * //   hasIssues: true,
 * //   duplicates: [],
 * //   conflicts: [{ indexes: [0, 1], role: "editor", resource: "article",
 * //                 action: "delete", effects: ["allow", "deny"] }],
 * //   invalid: []
 * // }
 */
function analyzePermissionRules(rules) {
  if (!Array.isArray(rules)) {
    throw new TypeError("analyzePermissionRules expects an array of rules");
  }

  const REQUIRED_FIELDS = ["role", "resource", "action", "effect"];
  const VALID_EFFECTS = ["allow", "deny"];

  const invalid = [];
  const groups = new Map(); // permission key -> array of { index, effect }
  const permissionFields = new Map(); // permission key -> { role, resource, action }

  // Indexed loop (not forEach) so sparse-array holes are visited and reported.
  for (let index = 0; index < rules.length; index++) {
    const rule = rules[index];

    if (rule === null || typeof rule !== "object" || Array.isArray(rule)) {
      invalid.push({ index, type: "not_an_object", field: null });
      continue;
    }

    let ruleIsValid = true;

    for (const field of REQUIRED_FIELDS) {
      if (!Object.prototype.hasOwnProperty.call(rule, field) || rule[field] === undefined) {
        invalid.push({ index, type: "missing_field", field });
        ruleIsValid = false;
      } else if (typeof rule[field] !== "string") {
        invalid.push({ index, type: "invalid_field_type", field });
        ruleIsValid = false;
      } else if (rule[field].trim() === "") {
        invalid.push({ index, type: "empty_field", field });
        ruleIsValid = false;
      }
    }

    if (ruleIsValid && !VALID_EFFECTS.includes(rule.effect)) {
      invalid.push({ index, type: "unsupported_effect", field: "effect" });
      ruleIsValid = false;
    }

    if (!ruleIsValid) continue;

    // JSON.stringify of the triple avoids collisions from delimiter characters.
    const key = JSON.stringify([rule.role, rule.resource, rule.action]);
    if (!groups.has(key)) {
      groups.set(key, []);
      permissionFields.set(key, {
        role: rule.role,
        resource: rule.resource,
        action: rule.action,
      });
    }
    groups.get(key).push({ index, effect: rule.effect });
  }

  const duplicates = [];
  const conflicts = [];

  for (const [key, entries] of groups) {
    const { role, resource, action } = permissionFields.get(key);

    const indexesByEffect = new Map();
    for (const { index, effect } of entries) {
      if (!indexesByEffect.has(effect)) indexesByEffect.set(effect, []);
      indexesByEffect.get(effect).push(index);
    }

    for (const [effect, indexes] of indexesByEffect) {
      if (indexes.length > 1) {
        duplicates.push({ indexes, role, resource, action, effect });
      }
    }

    if (indexesByEffect.size > 1) {
      conflicts.push({
        indexes: entries.map((entry) => entry.index),
        role,
        resource,
        action,
        effects: [...indexesByEffect.keys()],
      });
    }
  }

  return {
    hasIssues: duplicates.length > 0 || conflicts.length > 0 || invalid.length > 0,
    duplicates,
    conflicts,
    invalid,
  };
}

module.exports = { analyzePermissionRules };

"use strict";

/**
 * Background Job Dependency Validator
 *
 * Analyzes a collection of jobs and their `dependsOn` relationships before a
 * workflow is executed. It only inspects the supplied data: it never runs,
 * schedules, or persists jobs.
 *
 * Issue types:
 *  - invalid_job          malformed job object, id, or dependsOn value
 *  - duplicate_job_id     the same id appears on more than one job
 *  - missing_dependency   a dependsOn entry references no job in the workflow
 *  - self_dependency      a job lists its own id in dependsOn
 *  - circular_dependency  two or more jobs form a dependency cycle
 *
 * @example
 * const validateJobDependencies = require('./utils/validateJobDependencies');
 *
 * const result = validateJobDependencies([
 *   { id: "order", dependsOn: [] },
 *   { id: "invoice", dependsOn: ["order"] },
 * ]);
 * // result.valid === true, result.issues === []
 */

/**
 * @param {unknown} value
 * @returns {boolean} true for non-null, non-array objects
 */
function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Finds strongly connected components with more than one job (Tarjan's
 * algorithm). Each such component is a set of jobs that depend on each
 * other in a cycle. Separate cycles come back as separate components.
 *
 * @param {string[]} ids - Job ids in input order
 * @param {Map<string, Set<string>>} graph - id -> ids it depends on
 * @returns {string[][]} components, each ordered like `ids`
 */
function findCycles(ids, graph) {
  const position = new Map(ids.map((id, i) => [id, i]));
  const indexOf = new Map();
  const lowLink = new Map();
  const onStack = new Set();
  const stack = [];
  const components = [];
  let counter = 0;

  // Iterative rather than recursive, so very long dependency chains cannot
  // overflow the call stack. Each frame holds a job and an iterator over its
  // dependencies, which replaces the loop position a recursive call would keep.
  function visit(root) {
    const frames = [];

    function open(id) {
      indexOf.set(id, counter);
      lowLink.set(id, counter);
      counter++;
      stack.push(id);
      onStack.add(id);
      frames.push({ id, next: graph.get(id).values() });
    }

    open(root);
    while (frames.length > 0) {
      const frame = frames[frames.length - 1];
      const { id } = frame;
      const step = frame.next.next();

      if (!step.done) {
        const dep = step.value;
        if (!indexOf.has(dep)) {
          open(dep);
        } else if (onStack.has(dep)) {
          lowLink.set(id, Math.min(lowLink.get(id), indexOf.get(dep)));
        }
        continue;
      }

      // All dependencies of id are done: close its frame and fold its
      // lowLink into the job that opened it.
      frames.pop();
      if (frames.length > 0) {
        const parent = frames[frames.length - 1].id;
        lowLink.set(parent, Math.min(lowLink.get(parent), lowLink.get(id)));
      }

      if (lowLink.get(id) === indexOf.get(id)) {
        const component = [];
        let member;
        do {
          member = stack.pop();
          onStack.delete(member);
          component.push(member);
        } while (member !== id);

        if (component.length > 1) {
          components.push(component.sort((a, b) => position.get(a) - position.get(b)));
        }
      }
    }
  }

  for (const id of ids) {
    if (!indexOf.has(id)) visit(id);
  }
  return components;
}

/**
 * Validates a list of jobs and their dependencies.
 *
 * The input is never modified. Every problem found is reported, not just the
 * first one.
 *
 * @param {Array<{id: string, dependsOn?: string[]}>} jobs
 * @returns {{
 *   valid: boolean,
 *   issues: Array<{
 *     type: "invalid_job"|"duplicate_job_id"|"missing_dependency"|"self_dependency"|"circular_dependency",
 *     message: string,
 *     jobIds: string[],
 *     dependency?: string,
 *     index?: number
 *   }>
 * }}
 */
function validateJobDependencies(jobs) {
  const issues = [];

  if (!Array.isArray(jobs)) {
    issues.push({
      type: "invalid_job",
      message: "Jobs must be provided as an array",
      jobIds: [],
    });
    return { valid: false, issues };
  }

  // Pass 1: check each job's shape and collect valid ids and their dependencies.
  const idCounts = new Map();
  const declared = []; // { id, index, deps } for every job with a usable id
  const seenValidIds = [];

  jobs.forEach((job, index) => {
    if (!isObject(job)) {
      issues.push({
        type: "invalid_job",
        message: `Job at index ${index} must be an object`,
        jobIds: [],
        index,
      });
      return;
    }

    const id = job.id;
    if (typeof id !== "string" || id.trim() === "") {
      issues.push({
        type: "invalid_job",
        message: `Job at index ${index} must have a non-empty string id`,
        jobIds: [],
        index,
      });
      return;
    }

    idCounts.set(id, (idCounts.get(id) || 0) + 1);
    if (!seenValidIds.includes(id)) seenValidIds.push(id);

    const deps = [];
    if (job.dependsOn !== undefined) {
      if (!Array.isArray(job.dependsOn)) {
        issues.push({
          type: "invalid_job",
          message: `Job "${id}" has a dependsOn value that is not an array`,
          jobIds: [id],
          index,
        });
      } else {
        job.dependsOn.forEach((dep) => {
          if (typeof dep !== "string" || dep.trim() === "") {
            issues.push({
              type: "invalid_job",
              message: `Job "${id}" has a dependsOn entry that is not a non-empty string`,
              jobIds: [id],
              index,
            });
          } else {
            deps.push(dep);
          }
        });
      }
    }

    declared.push({ id, index, deps });
  });

  // Duplicate ids, reported once per id in input order.
  for (const id of seenValidIds) {
    if (idCounts.get(id) > 1) {
      issues.push({
        type: "duplicate_job_id",
        message: `Job id "${id}" is used by ${idCounts.get(id)} jobs`,
        jobIds: [id],
      });
    }
  }

  // Pass 2: dependency checks and graph construction.
  const graph = new Map(seenValidIds.map((id) => [id, new Set()]));

  for (const { id, index, deps } of declared) {
    for (const dep of deps) {
      if (dep === id) {
        issues.push({
          type: "self_dependency",
          message: `Job "${id}" depends on itself`,
          jobIds: [id],
          dependency: dep,
          index,
        });
      } else if (!idCounts.has(dep)) {
        issues.push({
          type: "missing_dependency",
          message: `Job "${id}" depends on "${dep}", which does not exist`,
          jobIds: [id],
          dependency: dep,
          index,
        });
      } else {
        graph.get(id).add(dep);
      }
    }
  }

  // Circular dependencies: one issue per cycle group.
  for (const component of findCycles(seenValidIds, graph)) {
    issues.push({
      type: "circular_dependency",
      message: `Circular dependency between jobs: ${component.join(", ")}`,
      jobIds: component,
    });
  }

  return { valid: issues.length === 0, issues };
}

module.exports = validateJobDependencies;
module.exports.validateJobDependencies = validateJobDependencies;

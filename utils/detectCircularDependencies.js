/**
 * Find every unique circular dependency path in a directed module graph.
 *
 * The graph is an object whose keys are module names and whose values are
 * arrays of the modules each key depends on. Each cycle is returned as a
 * path that starts and ends with the same module. Every cycle is reported
 * exactly once, starting from its alphabetically smallest module, so the
 * result does not depend on the order of the object's keys.
 *
 * Behaviour notes:
 * - Direct self-dependencies are reported as two-item cycles, e.g. `['a.js', 'a.js']`.
 * - Duplicate entries in a dependency array are ignored.
 * - A dependency that is not a key of the graph is treated as a module with
 *   no dependencies. It never completes a cycle and is not reported.
 * - Non-array values are treated as having no dependencies.
 * - The input graph is never mutated.
 *
 * @example
 * detectCircularDependencies({
 *   'userService.js': ['orderService.js'],
 *   'orderService.js': ['userService.js'],
 *   'paymentService.js': ['userService.js'],
 *   'logger.js': []
 * });
 * // => [['orderService.js', 'userService.js', 'orderService.js']]
 *
 * @example
 * detectCircularDependencies({ 'a.js': ['a.js'] });
 * // => [['a.js', 'a.js']]
 *
 * @param {Object<string, string[]>} graph Directed dependency graph.
 * @returns {string[][]} Every unique cycle path. Empty when there are no cycles.
 */
function detectCircularDependencies(graph) {
  if (!graph || typeof graph !== 'object') {
    return [];
  }

  const hasModule = (name) => Object.prototype.hasOwnProperty.call(graph, name);
  const modules = Object.keys(graph).sort();

  // Build a normalised adjacency list without touching the input.
  const adjacency = new Map();
  for (const name of modules) {
    const deps = Array.isArray(graph[name]) ? graph[name] : [];
    const known = [...new Set(deps)].filter(
      (dep) => typeof dep === 'string' && hasModule(dep)
    );
    adjacency.set(name, known);
  }

  const cycles = [];

  // Each cycle is found from its smallest module only: the search from
  // `start` never enters a module that sorts before `start`.
  for (const start of modules) {
    const path = [start];
    const onPath = new Set([start]);

    const visit = (current) => {
      for (const dep of adjacency.get(current)) {
        if (dep === start) {
          cycles.push([...path, start]);
        } else if (dep > start && !onPath.has(dep)) {
          path.push(dep);
          onPath.add(dep);
          visit(dep);
          onPath.delete(dep);
          path.pop();
        }
      }
    };

    visit(start);
  }

  return cycles;
}

module.exports = detectCircularDependencies;

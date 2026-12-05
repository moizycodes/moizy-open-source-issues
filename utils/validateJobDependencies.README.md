# validateJobDependencies

Checks a list of background jobs and their `dependsOn` relationships before a
workflow runs. It only analyzes the data you pass in. It does not execute,
schedule, or persist jobs, and it has no queue dependencies.

## Usage

```js
const validateJobDependencies = require('./utils/validateJobDependencies');

const result = validateJobDependencies([
  { id: 'order', dependsOn: [] },
  { id: 'invoice', dependsOn: ['order'] },
  { id: 'receipt', dependsOn: ['invoice'] },
]);

// result.valid === true
// result.issues === []
```

## Input

An array of job objects:

- `id` (required): a non-empty string.
- `dependsOn` (optional): an array of job ids. Omitted means no dependencies.

## Result

```js
{
  valid: boolean,       // true when issues is empty
  issues: [
    {
      type: string,     // one of the issue types below
      message: string,  // human-readable description
      jobIds: string[], // jobs affected by this issue
      dependency?: string, // the referenced id, for dependency issues
      index?: number       // position in the input array, when known
    }
  ]
}
```

Every problem is reported, not just the first one. The input is not modified.

## Issue types

| type                  | Meaning                                                        |
| --------------------- | -------------------------------------------------------------- |
| `invalid_job`         | A job is not an object, has a bad `id`, or has a malformed `dependsOn` (not an array, or an entry that is not a non-empty string). |
| `duplicate_job_id`    | Two or more jobs share an `id`. Reported once per duplicated id. |
| `missing_dependency`  | A `dependsOn` entry names a job that is not in the workflow.    |
| `self_dependency`     | A job lists its own `id` in `dependsOn`.                        |
| `circular_dependency` | Two or more jobs depend on each other in a loop. Each group of jobs that are linked through cycles is reported as one issue, listing all of its jobs. Groups with no shared jobs are reported separately. |

A self-dependency is reported only as `self_dependency`, not as a cycle.

If two cycles share a job, they are reported together as one `circular_dependency` issue, because the shared job links them into one group. For example, `a → b → a` and `b → c → b` produce a single issue with `jobIds: ['a', 'b', 'c']`.

## Examples

Circular dependency:

```js
validateJobDependencies([
  { id: 'job-a', dependsOn: ['job-b'] },
  { id: 'job-b', dependsOn: ['job-c'] },
  { id: 'job-c', dependsOn: ['job-a'] },
]);
// issues: [{ type: 'circular_dependency', jobIds: ['job-a', 'job-b', 'job-c'], ... }]
```

Missing dependency:

```js
validateJobDependencies([{ id: 'invoice', dependsOn: ['order'] }]);
// issues: [{ type: 'missing_dependency', jobIds: ['invoice'], dependency: 'order', ... }]
```

## Tests

```bash
node --test tests/validateJobDependencies.test.js
```

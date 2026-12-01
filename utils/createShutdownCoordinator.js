'use strict';

/** Largest delay setTimeout supports; larger values would fire after 1ms. */
const MAX_TIMEOUT = 2147483647;

/**
 * Coordinator lifecycle states.
 * @readonly
 * @enum {string}
 */
const STATES = Object.freeze({
    IDLE: 'idle',
    SHUTTING_DOWN: 'shutting-down',
    COMPLETED: 'completed',
    FAILED: 'failed',
});

/**
 * Error used to report that the shutdown time budget ran out while a task
 * was still running. The underlying operation is NOT cancelled.
 */
class ShutdownTimeoutError extends Error {
    /**
     * @param {string} taskName
     * @param {number} timeout
     */
    constructor(taskName, timeout) {
        super(
            `Shutdown timed out after ${timeout}ms while running task "${taskName}". ` +
            'The task may still be running; it was not cancelled.'
        );
        this.name = 'ShutdownTimeoutError';
        this.taskName = taskName;
        this.timeout = timeout;
    }
}

/**
 * @typedef {Object} TaskOptions
 * @property {number} [priority=0] Higher priority runs first. Ties run in
 *   registration order.
 */

/**
 * @typedef {Object} TaskInfo
 * @property {string} name
 * @property {number} priority
 */

/**
 * @typedef {Object} TaskSuccess
 * @property {string} name
 * @property {number} priority
 * @property {number} durationMs
 */

/**
 * @typedef {Object} TaskFailure
 * @property {string} name
 * @property {number} priority
 * @property {number} durationMs
 * @property {Error} error
 * @property {boolean} timedOut True if the task was still running when the
 *   shutdown timeout expired.
 */

/**
 * @typedef {Object} ShutdownResult
 * @property {'completed'|'failed'} state Final coordinator state.
 * @property {boolean} timedOut True if the shutdown timeout expired.
 * @property {number} durationMs Total shutdown time.
 * @property {TaskSuccess[]} succeeded Tasks that finished successfully.
 * @property {TaskFailure[]} failed Tasks that threw, rejected or timed out.
 * @property {TaskInfo[]} skipped Tasks never started because the timeout had
 *   already expired.
 */

/**
 * Creates a shutdown coordinator that runs registered cleanup tasks
 * sequentially, in priority order, with an overall timeout.
 *
 * Execution rules:
 * - Higher `priority` runs first (e.g. stop the HTTP server at 20 before
 *   disconnecting the database at 10).
 * - Tasks with equal priority run in registration order.
 * - Tasks run one at a time.
 * - A failing task never prevents later tasks from running.
 * - `timeout` is the total time budget for the whole shutdown. When it expires
 *   the running task is reported as failed (timed out) and remaining tasks are
 *   reported as skipped. Timed-out work is NOT cancelled - JavaScript promises
 *   cannot be cancelled - so it may still be running in the background.
 * - `execute()` is idempotent and never rejects.
 *
 * The coordinator never registers signal handlers and never calls
 * `process.exit()`.
 *
 * @param {Object} [options]
 * @param {number} [options.timeout=10000] Total shutdown budget in ms.
 *   Must be a positive, finite number.
 * @returns {{
 *   register: (name: string, handler: () => (void|Promise<void>), options?: TaskOptions) => void,
 *   execute: () => Promise<ShutdownResult>,
 *   getTasks: () => TaskInfo[],
 *   getState: () => string
 * }}
 * @throws {TypeError} If options or timeout are invalid.
 *
 * @example
 * const shutdown = createShutdownCoordinator({ timeout: 10000 });
 * shutdown.register('http-server', () => server.close(), { priority: 20 });
 * shutdown.register('database', () => db.disconnect(), { priority: 10 });
 * const result = await shutdown.execute();
 */
function createShutdownCoordinator(options = {}) {
    if (options === null || typeof options !== 'object' || Array.isArray(options)) {
        throw new TypeError('options must be an object');
    }

    const { timeout = 10000 } = options;
    if (typeof timeout !== 'number' || !Number.isFinite(timeout) || timeout <= 0) {
        throw new TypeError('timeout must be a positive, finite number');
    }
    if (timeout > MAX_TIMEOUT) {
        throw new RangeError(`timeout must be at most ${MAX_TIMEOUT}ms (about 24.8 days)`);
    }

    /** @type {{name: string, handler: Function, priority: number, order: number}[]} */
    const tasks = [];
    let state = STATES.IDLE;
    /** @type {Promise<ShutdownResult>|null} */
    let resultPromise = null;
    let counter = 0;

    /** @returns {typeof tasks} Tasks sorted by priority desc, then registration order. */
    function sortedTasks() {
        return [...tasks].sort((a, b) => b.priority - a.priority || a.order - b.order);
    }

    /**
     * Registers a named shutdown task.
     *
     * @param {string} name Unique, non-empty task name.
     * @param {() => (void|Promise<void>)} handler Cleanup function (sync or async).
     * @param {TaskOptions} [taskOptions]
     * @throws {TypeError} Invalid name, handler or priority.
     * @throws {Error} Duplicate name, or shutdown has already started.
     */
    function register(name, handler, taskOptions = {}) {
        if (state !== STATES.IDLE) {
            throw new Error(
                `Cannot register task "${name}": shutdown has already started (state: ${state})`
            );
        }
        if (typeof name !== 'string' || name.trim() === '') {
            throw new TypeError('task name must be a non-empty string');
        }
        if (typeof handler !== 'function') {
            throw new TypeError(`handler for task "${name}" must be a function`);
        }
        if (taskOptions === null || typeof taskOptions !== 'object') {
            throw new TypeError(`options for task "${name}" must be an object`);
        }
        const { priority = 0 } = taskOptions;
        if (typeof priority !== 'number' || !Number.isFinite(priority)) {
            throw new TypeError(`priority for task "${name}" must be a finite number`);
        }
        if (tasks.some((t) => t.name === name)) {
            throw new Error(`A task named "${name}" is already registered`);
        }

        tasks.push({ name, handler, priority, order: counter++ });
    }

    /**
     * Returns the registered tasks in the order they will execute.
     * @returns {TaskInfo[]}
     */
    function getTasks() {
        return sortedTasks().map(({ name, priority }) => ({ name, priority }));
    }

    /**
     * Returns the current coordinator state.
     * @returns {'idle'|'shutting-down'|'completed'|'failed'}
     */
    function getState() {
        return state;
    }

    /**
     * Runs one task, racing it against the remaining time budget.
     * Synchronous throws are converted into rejections.
     */
    async function runTask(task, remainingMs) {
        let timer;
        const timeoutPromise = new Promise((_, reject) => {
            timer = setTimeout(
                () => reject(new ShutdownTimeoutError(task.name, timeout)),
                remainingMs
            );
        });
        try {
            await Promise.race([
                new Promise((resolve) => resolve(task.handler())),
                timeoutPromise,
            ]);
        } finally {
            clearTimeout(timer);
        }
    }

    /** @returns {Promise<ShutdownResult>} */
    async function run() {
        const startedAt = Date.now();
        const deadline = startedAt + timeout;
        const succeeded = [];
        const failed = [];
        const skipped = [];
        let timedOut = false;

        for (const task of sortedTasks()) {
            const { name, priority } = task;
            const remaining = deadline - Date.now();

            if (timedOut || remaining <= 0) {
                timedOut = true;
                skipped.push({ name, priority });
                continue;
            }

            const taskStart = Date.now();
            try {
                await runTask(task, remaining);
                succeeded.push({ name, priority, durationMs: Date.now() - taskStart });
            } catch (error) {
                const isTimeout = error instanceof ShutdownTimeoutError;
                if (isTimeout) timedOut = true;
                failed.push({
                    name,
                    priority,
                    durationMs: Date.now() - taskStart,
                    error: error instanceof Error ? error : new Error(String(error)),
                    timedOut: isTimeout,
                });
            }
        }

        const hasProblems = failed.length > 0 || skipped.length > 0 || timedOut;
        state = hasProblems ? STATES.FAILED : STATES.COMPLETED;

        return {
            state,
            timedOut,
            durationMs: Date.now() - startedAt,
            succeeded,
            failed,
            skipped,
        };
    }

    /**
     * Runs all registered tasks. Calling it again returns the same promise,
     * so tasks never run twice. The promise never rejects: failures are
     * reported in the result.
     *
     * @returns {Promise<ShutdownResult>}
     */
    function execute() {
        if (resultPromise) return resultPromise;
        state = STATES.SHUTTING_DOWN;
        resultPromise = run();
        return resultPromise;
    }

    return { register, execute, getTasks, getState };
}

module.exports = { createShutdownCoordinator, ShutdownTimeoutError, STATES };
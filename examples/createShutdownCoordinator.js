'use strict';

const { createShutdownCoordinator } = require('../utils/createShutdownCoordinator');

// Fake resources standing in for a real HTTP server, worker and database.
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const server = { close: async () => { await sleep(50); console.log('http server closed'); } };
const worker = { stop: async () => { await sleep(20); console.log('background worker stopped'); } };
const database = { disconnect: async () => { await sleep(30); console.log('database disconnected'); } };

const shutdown = createShutdownCoordinator({ timeout: 5000 });

// Higher priority runs first: stop accepting traffic, stop workers, then close the database.
shutdown.register('http-server', () => server.close(), { priority: 30 });
shutdown.register('worker', () => worker.stop(), { priority: 20 });
shutdown.register('database', () => database.disconnect(), { priority: 10 });

console.log('Execution order:', shutdown.getTasks());

(async () => {
    const result = await shutdown.execute();
    console.log('Final state:', result.state);
    console.log('Succeeded:', result.succeeded.map((t) => t.name));
    console.log('Failed:', result.failed.map((t) => t.name));

    // In a real app you would call shutdown.execute() from your own signal handler:
    // process.on('SIGTERM', async () => { await shutdown.execute(); });
    // The coordinator never registers signal handlers or calls process.exit().
})();
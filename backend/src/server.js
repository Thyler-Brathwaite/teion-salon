import { createApp } from './app.js';
import { ConfigError, loadConfig } from './config/env.js';
import { systemClock } from './lib/clock.js';
import { connectDatabase } from './lib/database.js';
import { createLogger } from './lib/logger.js';
import { createShutdown } from './lib/shutdown.js';
import { startJobs } from './jobs/scheduler.js';
import { buildServerDeps } from './serverDeps.js';

let config;
try {
  config = loadConfig();
} catch (err) {
  if (!(err instanceof ConfigError)) throw err;
  console.error(err.message);
  process.exit(1);
}

const logger = createLogger({ level: config.logLevel });
const clock = systemClock;

// Connect (replica-set check), then migrate and seed before taking traffic
let db;
let deps;
try {
  db = await connectDatabase(config.mongodbUri);
  deps = await buildServerDeps(config, db, { clock, logger });
} catch (err) {
  logger.fatal({ err: { name: err.name, message: err.message } }, 'database startup failed');
  await db?.close().catch(() => {});
  process.exit(1);
}

const app = createApp(deps);

const server = app.listen(config.port, () => {
  logger.info({ port: config.port, nodeEnv: config.nodeEnv }, 'API listening');
});

const scheduler = startJobs({ jobs: deps.jobs, logger, problems: deps.problems });

const shutdown = createShutdown({ logger, scheduler, outbox: deps.outbox, server, problems: deps.problems, db, exit: process.exit });
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

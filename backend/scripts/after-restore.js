// After restoring a database snapshot: erase again the people who have deleted their account since (docs/runbook.md).
//   npm run restore:check                            counts them, erases nobody
//   npm run restore:check -- --apply --pause         erases them, and pauses online booking and reminders
//   npm run restore:check -- --apply --allow-many    when it refused and you are sure
// Reads backend/.env.restore (git-ignored), never backend/.env, so it can't run against the wrong place by habit.
import { ConfigError, loadConfig } from '../src/config/env.js';
import { connectDatabase } from '../src/lib/database.js';
import { createLogger } from '../src/lib/logger.js';
import { describeMongoUri } from '../src/lib/mongoUri.js';
import { buildServerDeps } from '../src/serverDeps.js';

const args = process.argv.slice(2);
const unknown = args.filter((a) => !['--apply', '--pause', '--allow-many'].includes(a));
if (unknown.length) {
  console.error(`Unknown option: ${unknown.join(' ')}`);
  process.exit(2);
}

let config;
try {
  config = loadConfig();
} catch (err) {
  if (!(err instanceof ConfigError)) throw err;
  console.error(`${err.message}\nPut the values for the restored database in backend/.env.restore (see docs/runbook.md).`);
  process.exit(1);
}

const { host, name } = describeMongoUri(config.mongodbUri);
console.log(`Database: ${host}/${name}\nClerk: ${config.clerk.secretKey.startsWith('sk_live_') ? 'live' : 'test'} account`);

// Building the services below fills an empty database, so a mistyped address is caught first
if (!name) {
  console.error('There is no database name in MONGODB_URI: it goes after the last slash, for example .../teion_salon');
  process.exit(1);
}
const db = await connectDatabase(config.mongodbUri);
try {
  if (!(await db.connection.db.collection('clients').findOne({}, { projection: { _id: 1 } }))) {
    console.error('This database has no clients, so it is not the restored one. Check the address and the database name. Nothing was written.');
    await db.close();
    process.exit(1);
  }
  // No timers are started: this only builds the services
  const { services } = await buildServerDeps(config, db, { logger: createLogger({ level: 'warn' }) });
  const result = await services.restore.reapplyErasures({ apply: args.includes('--apply'), allowMany: args.includes('--allow-many') });
  console.log(`People with an account: ${result.checked}\nNo longer in Clerk: ${result.missing}\nErased now: ${result.erased}`);
  if (result.refused) {
    console.error('Refused: too many look gone. Check that CLERK_SECRET_KEY is the same account this database was made with.');
    process.exitCode = 1;
  } else if (result.missing > result.erased) {
    console.log('Nobody was erased. Run it again with -- --apply --pause.');
  }
  if (args.includes('--pause') && !result.refused) {
    const before = await services.restore.pauseBookings();
    console.log(
      before
        ? `Online booking and reminders are paused. WRITE THIS DOWN, to put back in Admin → Schedule → Booking settings:\n  Minimum notice: ${before.minNoticeMinutes / 60} hours\n  Reminders: ${before.remindersEnabled ? 'on' : 'off'}`
        : 'Online booking was paused already.',
    );
  }
} finally {
  await db.close();
}

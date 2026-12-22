// 50 people reach for 10 times at the same moment, through the real app and a real database (Phase 7; 07 B7).
// Run it against the production cluster before opening, on a scratch database that it drops at the end:
//   LOAD_CHECK_URI="mongodb+srv://.../teion_load_check" npm run check:load
// The sign-in is a stand-in, and no email, Clerk or Upstash is involved: this is about the booking engine and
// the database.
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { addDays, salonDateOf } from '../src/domain/time.js';
import { reconcile } from '../src/domain/reconciliation.js';
import { systemClock } from '../src/lib/clock.js';
import { connectDatabase } from '../src/lib/database.js';
import { createLogger } from '../src/lib/logger.js';
import { describeMongoUri } from '../src/lib/mongoUri.js';
import { registerModels } from '../src/repositories/models.js';
import { buildServerDeps } from '../src/serverDeps.js';

const ZONE = 'America/Port_of_Spain';
const standInAuth = { kind: 'fake', authenticate: async (req) => (req.get('x-load-user') ? { userId: req.get('x-load-user') } : null) };
const at = (sorted, share) => Math.round(sorted[Math.ceil(share * sorted.length) - 1]);

export async function runLoadCheck({ uri, clients = 50, starts = 10, clock = systemClock }) {
  // It drops the database it uses, so only one named for this will do
  if (!describeMongoUri(uri).name.endsWith('_load_check')) {
    throw new Error('The load check drops its database, so the name must end in _load_check (for example teion_load_check)');
  }
  const config = loadConfig({ NODE_ENV: 'development', MONGODB_URI: uri, CLERK_SECRET_KEY: 'sk_test_unused', SALON_TIMEZONE: ZONE, FRONTEND_ORIGIN: 'http://localhost:5173' });
  const db = await connectDatabase(uri);
  let server;
  try {
    await db.connection.dropDatabase();
    const logger = createLogger({ level: 'error' });
    const app = createApp(await buildServerDeps(config, db, { clock, logger, auth: standInAuth }));
    const models = registerModels(db.connection);
    const users = Array.from({ length: clients }, (_, i) => `user_load${i}`);
    await models.Client.insertMany(
      users.map((clerkUserId, i) => ({ clerkUserId, email: `load${i}@example.com`, phone: `+1868555${String(i).padStart(4, '0')}`, firstName: 'Load', lastName: `Check ${i}`, status: 'approved', tier: 'returning', source: 'self_signup' })),
    );

    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    const call = (user, path, init = {}) =>
      fetch(`http://127.0.0.1:${server.address().port}/api/v1${path}`, { ...init, headers: { 'x-load-user': user, 'Content-Type': 'application/json', ...init.headers } });

    // A service anyone may book, and the first free time of each of the next open days
    const { data } = await (await call(users[0], '/services?kind=service')).json();
    const service = data.filter((s) => s.consultation === 'none' && s.questions.length === 0).sort((a, b) => a.durationMinutes - b.durationMinutes)[0];
    const times = [];
    for (let ahead = 3; times.length < starts && ahead < 45; ahead += 1) {
      const date = addDays(salonDateOf(clock.now(), ZONE), ahead);
      const day = await (await call(users[ahead % clients], `/availability/day?serviceId=${service.id}&date=${date}`)).json();
      if (day.startTimes?.length) times.push(day.startTimes[0].startAt);
    }
    if (times.length < starts) throw new Error(`Only ${times.length} open days found`);

    const answers = await Promise.all(
      users.map(async (user, i) => {
        const began = performance.now();
        const res = await call(user, '/me/appointments', { method: 'POST', headers: { 'Idempotency-Key': randomUUID() }, body: JSON.stringify({ serviceId: service.id, startAt: times[i % starts] }) });
        const body = await res.json();
        return { status: res.status, code: body.error?.code, ms: performance.now() - began };
      }),
    );
    const count = (test) => answers.filter(test).length;
    const booked = count((a) => a.status === 201);
    const refused = count((a) => a.status === 409 && a.code === 'SLOT_UNAVAILABLE');
    const ms = answers.map((a) => a.ms).sort((a, b) => a - b);
    const { count: mismatches } = await reconcile({ models, now: clock.now() });
    return { booked, refused, other: answers.length - booked - refused, p50Ms: at(ms, 0.5), p95Ms: at(ms, 0.95), mismatches };
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await db.connection.dropDatabase().catch(() => {});
    await db.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const uri = process.env.LOAD_CHECK_URI;
  if (!uri) {
    console.error('Set LOAD_CHECK_URI to a connection string whose database name ends in _load_check');
    process.exit(2);
  }
  const { host, name } = describeMongoUri(uri);
  console.log(`Database: ${host}/${name} (dropped at the end)`);
  const r = await runLoadCheck({ uri });
  console.log(`Booked: ${r.booked}\nTold the time was taken: ${r.refused}\nAnything else: ${r.other}\nClaims that don't match: ${r.mismatches}\nHalf answered within ${r.p50Ms} ms, 95 % within ${r.p95Ms} ms`);
  process.exitCode = r.booked === 10 && r.refused === 40 && r.mismatches === 0 ? 0 : 1;
}

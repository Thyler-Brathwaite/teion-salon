import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import fc from 'fast-check';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { connectDatabase } from '../../src/lib/database.js';
import { createFixedClock } from '../../src/lib/clock.js';
import { createMemoryLimiter } from '../../src/lib/rateLimiters.js';
import { buildServerDeps } from '../../src/serverDeps.js';
import { buildBookingApp, OWNER } from '../support/buildApp.js';
import { startDb } from '../support/db.js';
import { seedFixtures, clerkIdOf } from '../support/seed.js';
import { bookingHttp, expectError } from '../support/bookingHttp.js';
import { validEnv } from '../support/env.js';
import { T0, MINUTE, tt } from '../support/fixtures.js';

let ctx;
let fx;
let app;
let clock;
const http = bookingHttp(() => ({ app, fx }));

beforeAll(async () => {
  ctx = await startDb();
});
afterAll(async () => {
  await ctx?.stop();
});

// withLimiters(clock) builds test limiters on this setup's clock
async function setup({ withLimiters } = {}) {
  await ctx.reset();
  fx = await seedFixtures(ctx.models);
  clock = createFixedClock(T0);
  ({ app } = await buildBookingApp(ctx, { clock, limiters: withLimiters?.(clock) }));
}
beforeEach(() => setup());

const user = clerkIdOf('RET');
const day = (service, date) => request(app).get(`/api/v1/availability/day?serviceId=${fx.services[service]._id}&date=${date}`).set('x-test-user', user);
const month = (service, m) => request(app).get(`/api/v1/availability/month?serviceId=${fx.services[service]._id}&month=${m}`).set('x-test-user', user);
const localTimes = async (service, date) => (await http.ok(day(service, date), 200)).startTimes.map((s) => s.localTime);
const stateOf = async (service, date) => (await http.ok(month(service, date.slice(0, 7)), 200)).days.find((d) => d.date === date).state;
const close = (from, to, body = {}) =>
  request(app)
    .post('/api/v1/admin/closures')
    .set('x-test-user', OWNER)
    .set('Idempotency-Key', randomUUID())
    .send({ startAt: tt(from).toISOString(), endAt: tt(to).toISOString(), ...body });
const hold = (service, localStart) =>
  request(app)
    .post('/api/v1/admin/holds')
    .set('x-test-user', OWNER)
    .set('Idempotency-Key', randomUUID())
    .send({ serviceId: String(fx.services[service]._id), startAt: tt(localStart).toISOString() });

describe('availability routes (AVL)', () => {
  it('requires a signed-in user', async () => {
    expect((await request(app).get(`/api/v1/availability/day?serviceId=${fx.services.STY._id}&date=2026-11-04`)).status).toBe(401);
  });

  it('AVL-01 month 2026-11 for STY: every Tue and Sun from today on is closed', async () => {
    const res = await http.ok(month('STY', '2026-11'), 200);
    expect(res.timezone).toBe('America/Port_of_Spain');
    expect(res.days).toHaveLength(30);
    const tueSun = res.days.filter((d) => d.date >= '2026-11-02' && [0, 2].includes(new Date(`${d.date}T12:00:00Z`).getUTCDay()));
    expect(tueSun.length).toBe(8);
    expect(tueSun.every((d) => d.state === 'closed')).toBe(true);
  });

  it('the day view returns ISO startAt instants with the salon-local time', async () => {
    const res = await http.ok(day('STY', '2026-11-04'), 200);
    expect(res).toMatchObject({ date: '2026-11-04', timezone: 'America/Port_of_Spain' });
    expect(res.startTimes[0]).toEqual({ startAt: '2026-11-04T13:00:00.000Z', localTime: '09:00' });
  });

  it('AVL-04 WIG (120 + 15) on WED: the last offered start is 14:30', async () => {
    expect((await localTimes('WIG', '2026-11-04')).at(-1)).toBe('14:30');
  });

  it('AVL-06 STY booked WED 10:00 (block to 11:15): customer view drops 10:00–11:00, next start 11:30', async () => {
    await http.ok(http.customerBook('RET', 'STY', '2026-11-04T10:00'));
    const times = await localTimes('STY', '2026-11-04');
    expect(times).not.toContain('10:00');
    expect(times).not.toContain('11:00');
    expect(times).not.toContain('09:00'); // its block 09:00–10:15 would overlap
    expect(times[0]).toBe('11:30');
  });

  it('AVL-07 closure WED 13:00–15:00: starts whose block would overlap it are absent; the day is limited', async () => {
    await http.ok(close('2026-11-04T13:00', '2026-11-04T15:00'));
    const times = await localTimes('STY', '2026-11-04');
    for (const t of ['12:00', '12:30', '13:00', '13:30', '14:00', '14:30']) expect(times).not.toContain(t);
    expect(times).toContain('11:30');
    expect(times).toContain('15:00');
    expect(await stateOf('STY', '2026-11-04')).toBe('limited');
  });

  it('★AVL-07b (month part) a full-day closure WED → closed; the private reason is not in the response', async () => {
    await http.ok(close('2026-11-04T00:00', '2026-11-05T00:00', { publicLabel: 'Holiday', reason: 'Family wedding' }));
    const res = await month('STY', '2026-11');
    expect(res.body.days.find((d) => d.date === '2026-11-04').state).toBe('closed');
    expect(JSON.stringify(res.body)).not.toContain('Family wedding');
  });

  it('AVL-11 day view for an archived service → 422 SERVICE_UNAVAILABLE', async () => {
    expectError(await day('ARC', '2026-11-04'), 422, 'SERVICE_UNAVAILABLE');
    expectError(await month('ARC', '2026-11'), 422, 'SERVICE_UNAVAILABLE');
  });

  it('rejects malformed queries (400)', async () => {
    const bad = await request(app).get(`/api/v1/availability/day?serviceId=${fx.services.STY._id}&date=04-11-2026`).set('x-test-user', user);
    expectError(bad, 400, 'VALIDATION_FAILED');
    const extra = await request(app).get(`/api/v1/availability/day?serviceId=${fx.services.STY._id}&date=2026-11-04&x=1`).set('x-test-user', user);
    expectError(extra, 400, 'VALIDATION_FAILED');
  });

  it('★AVL-14 warm month cache → cancel → day and month both show the slot again', async () => {
    const appt = await http.ok(http.customerBook('RET', 'WIG', '2026-11-04T10:00')); // removes STY 09:00–12:00
    expect(await stateOf('STY', '2026-11-04')).toBe('limited'); // warms the cache
    await http.ok(http.ownerCancel(appt.id), 200);
    expect(await localTimes('STY', '2026-11-04')).toContain('10:00');
    expect(await stateOf('STY', '2026-11-04')).toBe('available');
  });

  it('the month view is cached for 30 s: a change made outside the booking service shows only after expiry', async () => {
    const appt = await http.ok(http.customerBook('RET', 'WIG', '2026-11-04T10:00'));
    expect(await stateOf('STY', '2026-11-04')).toBe('limited');
    await ctx.models.Appointment.updateOne({ _id: appt.id }, { status: 'cancelled' });
    expect(await stateOf('STY', '2026-11-04')).toBe('limited');
    expect(await localTimes('STY', '2026-11-04')).toContain('10:00'); // the day view is never cached
    clock.advance(30_000);
    expect(await stateOf('STY', '2026-11-04')).toBe('available');
  });

  it('★AVL-15 an active owner hold on WED 10:00 hides it from the customer day view until it expires (and HLD-01)', async () => {
    await http.ok(hold('STY', '2026-11-04T10:00'));
    expect(await localTimes('STY', '2026-11-04')).not.toContain('10:00');
    clock.set(new Date(T0.getTime() + 20 * MINUTE));
    expect(await localTimes('STY', '2026-11-04')).toContain('10:00');
  });

  it('SBY-10 cancel, then read the day view immediately → the slot is visible', async () => {
    const appt = await http.ok(http.customerBook('RET', 'STY', '2026-11-04T10:00'));
    expect(await localTimes('STY', '2026-11-04')).not.toContain('10:00');
    await http.ok(http.ownerCancel(appt.id), 200);
    expect(await localTimes('STY', '2026-11-04')).toContain('10:00');
  });

  it(
    'AVL-12 property: every offered start can be booked (25 random fixtures)',
    async () => {
      const bookable = ['2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-09', '2026-11-11', '2026-11-14'];
      const quarter = fc.integer({ min: 36, max: 67 }).map((q) => `${String(Math.floor(q / 4)).padStart(2, '0')}:${String((q % 4) * 15).padStart(2, '0')}`);
      const scenario = fc.record({
        service: fc.constantFrom('STY', 'WIG', 'MKO', 'Z60'),
        date: fc.constantFrom(...bookable),
        existing: fc.array(fc.record({ service: fc.constantFrom('STY', 'WIG', 'Z60'), time: quarter }), { maxLength: 3 }),
        closure: fc.option(fc.record({ from: quarter, quarters: fc.integer({ min: 1, max: 8 }) }), { nil: null }),
      });

      await fc.assert(
        fc.asyncProperty(scenario, async ({ service, date, existing, closure }) => {
          await setup();
          for (const e of existing) await http.ownerBook('RET2', e.service, `${date}T${e.time}`); // some fail (overlap, hours): fine
          if (closure) {
            const from = tt(`${date}T${closure.from}`);
            await request(app)
              .post('/api/v1/admin/closures')
              .set('x-test-user', OWNER)
              .set('Idempotency-Key', randomUUID())
              .send({ startAt: from.toISOString(), endAt: new Date(from.getTime() + closure.quarters * 15 * MINUTE).toISOString() });
          }
          const { startTimes } = await http.ok(day(service, date), 200);
          for (const { localTime } of startTimes) {
            const booked = await http.ok(http.customerBook('RET', service, `${date}T${localTime}`));
            await http.ok(http.ownerCancel(booked.id), 200); // restores the database for the next start
          }
        }),
        { numRuns: 25 },
      );
    },
    240_000,
  );
});

describe('write rate limit (SEC-02)', () => {
  it('SEC-02 with the write limit at 2, the third keyed write → 429 RATE_LIMITED with Retry-After; reads are not counted', async () => {
    await setup({ withLimiters: (c) => ({ write: createMemoryLimiter({ limit: 2, windowMs: 60_000, clock: c }) }) });
    for (let i = 0; i < 3; i += 1) await http.ok(day('STY', '2026-11-04'), 200);
    await http.ok(http.customerBook('RET', 'STY', '2026-11-04T10:00'));
    await http.ok(http.customerBook('RET', 'STY', '2026-11-04T14:00'));
    const third = await http.customerBook('RET', 'STY', '2026-11-05T10:00');
    expectError(third, 429, 'RATE_LIMITED');
    expect(Number(third.headers['retry-after'])).toBeGreaterThan(0);
    expect(await ctx.models.Appointment.countDocuments()).toBe(2);
  });

  it('the write limit is per user and covers the owner routes that take a key', async () => {
    await setup({ withLimiters: (c) => ({ write: createMemoryLimiter({ limit: 1, windowMs: 60_000, clock: c }) }) });
    await http.ok(http.customerBook('RET', 'STY', '2026-11-04T10:00'));
    await http.ok(http.customerBook('RET2', 'STY', '2026-11-04T14:00'));
    await http.ok(close('2026-11-05T09:00', '2026-11-05T10:00'));
    expectError(await hold('STY', '2026-11-06T10:00'), 429, 'RATE_LIMITED');
  });
});

describe('server wiring', () => {
  it('buildServerDeps migrates and seeds a fresh database; /ready → 200 and the placeholder services are bookable', async () => {
    const db = await connectDatabase(ctx.replSet.getUri('teion_smoke'));
    try {
      await db.connection.dropDatabase();
      const config = loadConfig(validEnv);
      const deps = await buildServerDeps(config, db, { clock: createFixedClock(T0) });
      const server = createApp(deps);

      expect((await request(server).get('/api/v1/ready')).status).toBe(200);
      const settings = await db.connection.collection('bookingsettings').findOne({ _id: 'booking' });
      expect(settings.timezone).toBe('America/Port_of_Spain');
      const indexes = await db.connection.collection('slotclaims').indexes();
      expect(indexes.some((i) => i.unique && i.key.resourceId === 1 && i.key.slotStart === 1)).toBe(true);
      const service = await db.connection.collection('services').findOne({ active: true });
      expect(service).toBeTruthy();
      expect(deps.limiters.write).toBeTruthy();
      expect(deps.services.booking).toBeTruthy();
      expect(deps.services.availability).toBeTruthy();
      expect(deps.outbox).toBeNull();
      expect(deps.jobs.map((j) => j.name)).toEqual(['reminders', 'standby-sweep', 'holidays', 'hold-sweep', 'reconcile']);
    } finally {
      await db.close();
    }
  });

  it('buildServerDeps adds the outbox poll when Resend is configured (no timers are started)', async () => {
    const db = await connectDatabase(ctx.replSet.getUri('teion_smoke_resend'));
    try {
      await db.connection.dropDatabase();
      const config = loadConfig({ ...validEnv, RESEND_API_KEY: 're_fakekey123', EMAIL_FROM: 'Teion <onboarding@resend.dev>' });
      const deps = await buildServerDeps(config, db, { clock: createFixedClock(T0) });
      expect(deps.outbox).toBeTruthy();
      expect(deps.jobs.map((j) => j.name)).toEqual(['outbox-poll', 'reminders', 'standby-sweep', 'holidays', 'hold-sweep', 'reconcile']);
    } finally {
      await db.close();
    }
  });

  // Phone companies put many customers behind one address (Phase 7, decision 7)
  it('SEC-02d: public reads are limited to 300 a minute per address (04 §7)', async () => {
    const db = await connectDatabase(ctx.replSet.getUri('teion_smoke_public'));
    try {
      const deps = await buildServerDeps(loadConfig(validEnv), db, { clock: createFixedClock(T0) });
      expect((await deps.limiters.public.limit('ip:203.0.113.1')).limit).toBe(300);
    } finally {
      await db.close();
    }
  });

  // Each booking or cancel emails the owner: the hourly cap bounds what one account can send
  it('SEC-02c: keyed writes are limited to 10 a minute and 30 an hour per user (04 §7)', async () => {
    const db = await connectDatabase(ctx.replSet.getUri('teion_smoke_limits'));
    try {
      await db.connection.dropDatabase();
      const clock = createFixedClock(T0);
      const config = loadConfig({ ...validEnv, UPSTASH_REDIS_REST_URL: undefined, UPSTASH_REDIS_REST_TOKEN: undefined });
      const { limiters } = await buildServerDeps(config, db, { clock });
      const burst = async (n, key = 'user:a') => {
        const results = [];
        for (let i = 0; i < n; i += 1) results.push((await limiters.write.limit(key)).success);
        return results;
      };
      expect(await burst(11)).toEqual([...Array(10).fill(true), false]);
      clock.advance(MINUTE);
      expect(await burst(10)).toEqual(Array(10).fill(true));
      clock.advance(MINUTE);
      expect(await burst(10)).toEqual(Array(10).fill(true));
      clock.advance(MINUTE);
      const overHour = await limiters.write.limit('user:a');
      expect(overHour.success).toBe(false);
      expect(overHour.resetAt).toEqual(new Date('2026-11-02T13:00:00Z'));
      expect(await burst(1, 'user:b')).toEqual([true]);
      clock.set('2026-11-02T13:00:00Z');
      expect(await burst(1)).toEqual([true]);
    } finally {
      await db.close();
    }
  });
});

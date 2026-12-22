import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp, OWNER } from '../support/buildApp.js';
import { bookingHttp } from '../support/bookingHttp.js';
import { startDb } from '../support/db.js';
import { seedFixtures, clerkIdOf } from '../support/seed.js';
import { T0, tt } from '../support/fixtures.js';

// HOL-06..13: public holidays closed automatically (public holidays plan, Tasks 3–4). T0 is Mon 2 Nov 2026
// 08:00 salon time; the look-ahead (3 months + 31 days) then reaches 5 Mar 2027: 25 Dec, 26 Dec and 1 Jan.
let ctx;
let fx;
let env;
let clock;
const http = bookingHttp(() => ({ app: env.app, fx }));

beforeAll(async () => {
  ctx = await startDb();
});
afterAll(async () => {
  await ctx?.stop();
});

async function setup() {
  await ctx.reset();
  fx = await seedFixtures(ctx.models);
  clock = createFixedClock(T0);
  env = await buildBookingApp(ctx, { clock });
}
beforeEach(() => setup());

const closures = () => ctx.models.Closure.find({}).sort({ startAt: 1 }).lean();
const holidayKeys = async () => (await closures()).map((c) => c.holidayKey ?? null);
const book = (local, name = 'RET') =>
  request(env.app)
    .post('/api/v1/me/appointments')
    .set('x-test-user', clerkIdOf(name))
    .set('Idempotency-Key', randomUUID())
    .send({ serviceId: String(fx.services.STY._id), startAt: tt(local).toISOString() });
const ownerPost = (path, body = {}) => request(env.app).post(`/api/v1${path}`).set('x-test-user', OWNER).set('Idempotency-Key', randomUUID()).send(body);
const keepOpen = async (date) => ctx.models.BookingSettings.updateOne({ _id: 'booking' }, { $addToSet: { holidaysKeptOpen: date } });
// An owner booking on a holiday (Fri 1 Jan 2027 is open in the seeded hours and inside the horizon)
const ownerBook = (local) =>
  ownerPost('/admin/appointments', { clientId: String(fx.clients.RET._id), serviceId: String(fx.services.STY._id), startAt: tt(local).toISOString(), notifyClient: false });

describe('the holiday job (HOL-06..11)', () => {
  it('HOL-06 closes each fixed holiday in reach as a whole day, once', async () => {
    const first = await env.holidays.ensureClosures();
    expect(first.closed).toEqual(['2026-12-25', '2026-12-26', '2027-01-01']);
    const rows = await closures();
    expect(rows.map((c) => [c.holidayKey, c.publicLabel, c.reason])).toEqual([
      ['2026-12-25', 'Christmas Day', 'Public holiday, added automatically'],
      ['2026-12-26', 'Boxing Day', 'Public holiday, added automatically'],
      ['2027-01-01', "New Year's Day", 'Public holiday, added automatically'],
    ]);
    expect(rows[1].startAt).toEqual(tt('2026-12-26T00:00'));
    expect(rows[1].endAt).toEqual(tt('2026-12-27T00:00'));
    const audits = await ctx.models.AuditLog.find({ action: 'closure.create' }).lean();
    expect(audits).toHaveLength(3);
    expect(audits.every((a) => a.actor.type === 'system')).toBe(true);

    expect((await env.holidays.ensureClosures()).closed).toEqual([]);
    expect(await closures()).toHaveLength(3);
  });

  it('HOL-07 leaves alone a day kept open, a day with its own closure, and asks about a booked day (still bookable)', async () => {
    await keepOpen('2026-12-25');
    await http.ok(ownerPost('/admin/closures', { startAt: tt('2026-12-26T10:00').toISOString(), endAt: tt('2026-12-26T12:00').toISOString() }));
    await http.ok(ownerBook('2027-01-01T10:00'));

    const plan = await env.holidays.plan();
    expect(plan.close).toEqual([]);
    expect(plan.ask).toEqual([{ date: '2027-01-01', name: "New Year's Day", appointmentCount: 1 }]);
    expect((await env.holidays.ensureClosures()).closed).toEqual([]);
    expect(await holidayKeys()).toEqual([null]);
  });

  it('HOL-08 run on the holiday itself, it closes the whole day', async () => {
    clock.set(tt('2026-12-26T10:00'));
    const { closed } = await env.holidays.ensureClosures();
    expect(closed).toContain('2026-12-26');
    const boxing = (await closures()).find((c) => c.holidayKey === '2026-12-26');
    expect(boxing.startAt).toEqual(tt('2026-12-26T00:00'));
  });

  it('HOL-09 once the booking on a holiday is cancelled, the next run closes it', async () => {
    const appt = await http.ok(ownerBook('2027-01-01T10:00'));
    await env.holidays.ensureClosures();
    expect(await holidayKeys()).not.toContain('2027-01-01');
    expect((await ownerPost(`/admin/appointments/${appt.id}/cancel`, { reason: 'Holiday', notifyClient: false })).status).toBe(200);
    expect((await env.holidays.ensureClosures()).closed).toEqual(['2027-01-01']);
    expect((await env.holidays.plan()).ask).toEqual([]);
  });

  it('HOL-10 an active hold on a holiday skips that day without failing; it closes once the hold is gone', async () => {
    const { hold } = await http.ok(ownerPost('/admin/holds', { serviceId: String(fx.services.STY._id), startAt: tt('2026-12-26T10:00').toISOString() }));
    const first = await env.holidays.ensureClosures();
    expect(first.skipped).toEqual(['2026-12-26']);
    expect(first.closed).toEqual(['2026-12-25', '2027-01-01']);
    expect((await request(env.app).post(`/api/v1/admin/holds/${hold.id}/release`).set('x-test-user', OWNER).send({})).status).toBeLessThan(300);
    expect((await env.holidays.ensureClosures()).closed).toEqual(['2026-12-26']);
  });

  it('HOL-11 looks three months and 31 days ahead', async () => {
    await env.holidays.ensureClosures();
    expect(await holidayKeys()).not.toContain('2027-03-30');
    clock.set(tt('2027-02-01T08:00'));
    await env.holidays.ensureClosures();
    expect(await holidayKeys()).toContain('2027-03-30');
  });
});

describe('Needs you and Keep open (HOL-12..13)', () => {
  const summary = (user = OWNER) => request(env.app).get('/api/v1/admin/summary').set('x-test-user', user);
  const keep = (date, user = OWNER) => request(env.app).post(`/api/v1/admin/holidays/${date}/keep-open`).set('x-test-user', user).send();

  it('HOL-12 the summary lists holidays waiting for a decision; customers are refused', async () => {
    await http.ok(ownerBook('2027-01-01T10:00'));
    const res = await summary();
    expect(res.status).toBe(200);
    expect(res.body.holidaysToDecide).toEqual([{ date: '2027-01-01', name: "New Year's Day", appointmentCount: 1 }]);
    expect((await summary(clerkIdOf('RET'))).status).toBe(403);
  });

  it('HOL-13 Keep open takes the holiday off the list for good, with an Activity row', async () => {
    const booked = await http.ok(ownerBook('2027-01-01T10:00'));
    expect((await keep('2027-01-01')).status).toBe(204);
    expect((await keep('2027-01-01')).status).toBe(204);
    expect((await summary()).body.holidaysToDecide).toEqual([]);
    expect((await ownerPost(`/admin/appointments/${booked.id}/cancel`, { reason: 'Test', notifyClient: false })).status).toBe(200);
    await env.holidays.ensureClosures();
    expect(await holidayKeys()).not.toContain('2027-01-01');
    const rows = await ctx.models.AuditLog.find({ action: 'holiday.keep_open' }).lean();
    expect(rows).toHaveLength(2);
    expect(rows[0].changes).toEqual({ holidaysKeptOpen: [null, '2027-01-01'] });
  });

  it('HOL-13 only a fixed holiday from today on can be kept open, and only by the owner', async () => {
    expect((await keep('2026-12-24')).status).toBe(400);
    expect((await keep('2026-01-01')).status).toBe(400);
    expect((await keep('not-a-date')).status).toBe(400);
    expect((await keep('2026-12-26', clerkIdOf('RET'))).status).toBe(403);
  });
});

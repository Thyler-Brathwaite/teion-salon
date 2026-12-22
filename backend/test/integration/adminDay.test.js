// B6B-E (ADM-10) and B6B-M (ADM-18) over HTTP: the owner's day view and next openings.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp, OWNER } from '../support/buildApp.js';
import { startDb } from '../support/db.js';
import { seedFixtures, clerkIdOf } from '../support/seed.js';
import { T0, tt } from '../support/fixtures.js';

let ctx;
let fx;
let app;

beforeAll(async () => {
  ctx = await startDb();
});
afterAll(async () => {
  await ctx?.stop();
});
beforeEach(async () => {
  await ctx.reset();
  fx = await seedFixtures(ctx.models);
  ({ app } = await buildBookingApp(ctx, { clock: createFixedClock(T0) }));
});

async function appointment(startAt, minutes = 60) {
  const s = fx.services.STY;
  const endAt = new Date(startAt.getTime() + minutes * 60_000);
  const doc = await ctx.models.Appointment.create({
    clientId: fx.clients.RET._id,
    service: { serviceId: s._id, name: s.name, durationMinutes: minutes, bufferAfterMinutes: 15, priceCents: s.priceCents, currency: 'TTD', serviceVersion: 1 },
    startAt,
    endAt,
    blockEndAt: new Date(endAt.getTime() + 15 * 60_000),
    salonDate: startAt.toISOString().slice(0, 10),
    timezone: 'America/Port_of_Spain',
    status: 'confirmed',
    source: 'admin',
    createdBy: { actorType: 'owner', clerkUserId: OWNER },
    createdAt: T0,
    updatedAt: T0,
  });
  return String(doc._id);
}

async function closure(startAt, endAt, publicLabel = '') {
  return String((await ctx.models.Closure.create({ startAt, endAt, publicLabel, reason: 'private', createdBy: { clerkUserId: OWNER } }))._id);
}

const day = (query) => request(app).get(`/api/v1/admin/availability/day${query}`).set('x-test-user', OWNER);
const next = (query) => request(app).get(`/api/v1/admin/availability/next${query}`).set('x-test-user', OWNER);
const at = (body, hhmm) => body.starts.find((s) => s.localTime === hhmm);

describe('GET /admin/availability/day (ADM-10)', () => {
  it('every 15-minute start with its reasons, from the database', async () => {
    const a = await appointment(tt('2026-11-04T10:00'));
    const c = await closure(tt('2026-11-04T15:00'), tt('2026-11-04T16:00'), 'Training');
    const res = await day(`?date=2026-11-04&serviceId=${fx.services.STY._id}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ date: '2026-11-04', timezone: 'America/Port_of_Spain', service: { id: String(fx.services.STY._id), durationMinutes: 60, bufferAfterMinutes: 15 } });
    expect(res.body.starts).toHaveLength(64);
    expect(at(res.body, '06:00')).toEqual({ startAt: '2026-11-04T10:00:00.000Z', localTime: '06:00', blockedBy: [{ code: 'OUTSIDE_OPENING_HOURS', overridable: true }] });
    expect(at(res.body, '09:30').blockedBy).toEqual([{ code: 'SLOT_UNAVAILABLE', overridable: false, appointmentId: a }]);
    expect(at(res.body, '11:15').blockedBy).toEqual([]);
    expect(at(res.body, '15:00').blockedBy).toEqual([{ code: 'SLOT_UNAVAILABLE', overridable: false, closureId: c, publicLabel: 'Training' }]);
  });

  it('an archived service still answers; bad input is 400/404; a customer is 403', async () => {
    expect((await day(`?date=2026-11-04&serviceId=${fx.services.ARC._id}`)).status).toBe(200);
    expect((await day(`?date=2026-11-31&serviceId=${fx.services.STY._id}`)).status).toBe(400);
    expect((await day('?date=2026-11-04&serviceId=nope')).status).toBe(400);
    expect((await day('?date=2026-11-04&serviceId=0123456789abcdef01234567')).status).toBe(404);
    const customer = await request(app).get(`/api/v1/admin/availability/day?date=2026-11-04&serviceId=${fx.services.STY._id}`).set('x-test-user', clerkIdOf('RET'));
    expect(customer.status).toBe(403);
  });
});

describe('GET /admin/availability/next (ADM-18)', () => {
  it('the earliest free starts in time order, past the notice, booked time and closures', async () => {
    // T0 = Mon 2 Nov 08:00; the 12-hour notice ends 20:00, after Monday's hours. Tue is closed.
    await appointment(tt('2026-11-04T09:00')); // Wed 09:00–10:15 with its buffer
    await closure(tt('2026-11-04T10:00'), tt('2026-11-04T11:00'));
    const res = await next(`?serviceId=${fx.services.STY._id}&count=3`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual({
      timezone: 'America/Port_of_Spain',
      starts: [
        { startAt: tt('2026-11-04T11:00').toISOString(), localTime: '11:00', date: '2026-11-04' },
        { startAt: tt('2026-11-04T11:30').toISOString(), localTime: '11:30', date: '2026-11-04' },
        { startAt: tt('2026-11-04T12:00').toISOString(), localTime: '12:00', date: '2026-11-04' },
      ],
    });
  });

  it('defaults to 6 and starts from `from`', async () => {
    const res = await next(`?serviceId=${fx.services.STY._id}&from=${encodeURIComponent(tt('2026-11-05T15:00').toISOString())}`);
    expect(res.body.starts).toHaveLength(6);
    expect(res.body.starts[0]).toMatchObject({ localTime: '15:00', date: '2026-11-05' });
    expect(res.body.starts.at(-1)).toMatchObject({ date: '2026-11-06' });
  });

  it('stops after 14 salon days when everything is full', async () => {
    // Closed from now for 20 days
    await closure(tt('2026-11-02T00:00'), tt('2026-11-22T00:00'));
    const res = await next(`?serviceId=${fx.services.STY._id}&count=6`);
    expect(res.status).toBe(200);
    expect(res.body.starts).toEqual([]);
  });

  it('count over 20 is 400; a customer is 403', async () => {
    expect((await next(`?serviceId=${fx.services.STY._id}&count=21`)).status).toBe(400);
    const customer = await request(app).get(`/api/v1/admin/availability/next?serviceId=${fx.services.STY._id}`).set('x-test-user', clerkIdOf('RET'));
    expect(customer.status).toBe(403);
  });
});

describe("AVL-16: Teion's long services on the owner's day view", () => {
  const balayage = () => ctx.models.Service.create({ slug: 'balayage', name: 'Balayage', group: 'colour', priceType: 'consultation', priceCents: null, durationMinutes: 360, shortestMinutes: 240, bufferAfterMinutes: 15, consultation: 'required', questions: ['length', 'thickness'] });
  const free = (body) => body.starts.filter((s) => s.blockedBy.length === 0).map((s) => s.localTime);

  it('balayage (360 + 15) on a 09:00–17:00 day starts only from 09:00 to 10:45', async () => {
    const svc = await balayage();
    const res = await day(`?date=2026-11-04&serviceId=${svc._id}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(free(res.body)).toEqual(['09:00', '09:15', '09:30', '09:45', '10:00', '10:15', '10:30', '10:45']);
  });

  it('on a day with a 12:00–13:00 break it has no start at all', async () => {
    const svc = await balayage();
    await ctx.models.OpeningHours.updateOne({ weekday: 3 }, { intervals: [{ start: '09:00', end: '12:00' }, { start: '13:00', end: '17:00' }] });
    const res = await day(`?date=2026-11-04&serviceId=${svc._id}`);
    expect(free(res.body)).toEqual([]);
  });
});

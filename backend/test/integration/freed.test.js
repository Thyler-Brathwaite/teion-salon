// B6c Task 3 (F7B-H): GET /admin/freed — today's cancellations that start later
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp, OWNER } from '../support/buildApp.js';
import { bookingHttp } from '../support/bookingHttp.js';
import { startDb } from '../support/db.js';
import { seedFixtures, clerkIdOf } from '../support/seed.js';
import { T0, HOUR, tt } from '../support/fixtures.js';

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
beforeEach(async () => {
  await ctx.reset();
  fx = await seedFixtures(ctx.models);
  clock = createFixedClock(T0);
  ({ app } = await buildBookingApp(ctx, { clock }));
});

const owner = (method, path) => request(app)[method](`/api/v1/admin${path}`).set('x-test-user', OWNER);
const keyed = (path, body) => owner('post', path).set('Idempotency-Key', randomUUID()).send(body);

// Book Fri 6 Nov 11:00 for RET and cancel it now (T0, Mon 2 Nov 08:00)
async function bookAndCancel(local = '2026-11-06T11:00', name = 'RET') {
  const booked = await http.ok(http.ownerBook(name, 'STY', local));
  await http.ok(http.ownerCancel(booked.id), 200);
  return booked;
}

// A cancelled appointment written directly, for times the API can't produce
async function cancelledRow({ startLocal, cancelledAt }) {
  const s = fx.services.STY;
  const startAt = tt(startLocal);
  return ctx.models.Appointment.create({
    clientId: fx.clients.RET._id,
    service: { serviceId: s._id, name: s.name, durationMinutes: 60, bufferAfterMinutes: 15, priceCents: s.priceCents, currency: 'TTD', serviceVersion: 1 },
    startAt,
    endAt: new Date(startAt.getTime() + HOUR),
    blockEndAt: new Date(startAt.getTime() + HOUR + 15 * 60_000),
    salonDate: startLocal.slice(0, 10),
    timezone: 'America/Port_of_Spain',
    status: 'cancelled',
    cancellation: { at: cancelledAt, byActorType: 'owner', byClerkUserId: OWNER, reason: 'x', late: false },
    source: 'admin',
    createdBy: { actorType: 'owner', clerkUserId: OWNER },
    createdAt: tt('2026-10-20T10:00'),
    updatedAt: cancelledAt,
  });
}

describe('GET /admin/freed (FRD-01..03)', () => {
  it('FRD-01 lists today\'s cancellations that start later, newest cancel first, with stillFree, candidates and hold', async () => {
    const a = await bookAndCancel('2026-11-06T11:00');
    clock.advance?.(60_000);
    const b = await bookAndCancel('2026-11-07T10:00');
    // a standby client for Fri 6 Nov, STY, any part of the day
    const entry = await keyed('/standby', { clientId: String(fx.clients.RET2._id), serviceId: String(fx.services.STY._id), preferredDate: '2026-11-06' });
    expect(entry.status, JSON.stringify(entry.body)).toBe(201);
    // Teion holds Sat's freed time
    const hold = await keyed('/holds', { serviceId: String(fx.services.STY._id), startAt: tt('2026-11-07T10:00').toISOString() });
    expect(hold.status, JSON.stringify(hold.body)).toBe(201);

    const res = await owner('get', '/freed');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data.map((f) => f.appointmentId)).toEqual([b.id, a.id]);
    const [sat, fri] = res.body.data;
    expect(fri).toEqual({
      appointmentId: a.id,
      service: { id: String(fx.services.STY._id), name: fx.services.STY.name },
      startAt: tt('2026-11-06T11:00').toISOString(),
      endAt: tt('2026-11-06T12:00').toISOString(),
      salonDate: '2026-11-06',
      cancelledAt: expect.any(String),
      stillFree: true,
      canHold: true,
      candidates: 1,
      hold: null,
    });
    expect(sat.stillFree).toBe(true); // held by Teion, not taken
    expect(sat.candidates).toBe(0);
    expect(sat.hold).toEqual({ id: hold.body.hold.id, expiresAt: hold.body.hold.expiresAt, extendedOnce: false });
  });

  it('FRD-02 a freed time booked again reads stillFree: false', async () => {
    await bookAndCancel('2026-11-06T11:00');
    await http.ok(http.ownerBook('RET2', 'STY', '2026-11-06T11:00'));
    const res = await owner('get', '/freed');
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].stillFree).toBe(false);
  });

  it('FRD-03 yesterday\'s cancellations and ones whose time has passed are not listed; at most 10', async () => {
    await cancelledRow({ startLocal: '2026-11-06T11:00', cancelledAt: tt('2026-11-01T20:00') }); // cancelled yesterday
    await cancelledRow({ startLocal: '2026-11-02T07:00', cancelledAt: tt('2026-11-02T06:00') }); // today, but already started
    for (let i = 0; i < 12; i += 1) await cancelledRow({ startLocal: `2026-11-${String(10 + i).padStart(2, '0')}T11:00`, cancelledAt: new Date(T0.getTime() - (i + 1) * 60_000) });
    const res = await owner('get', '/freed');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(10);
    expect(res.body.data[0].salonDate).toBe('2026-11-10'); // the newest cancel
    expect(res.body.data.some((f) => ['2026-11-06', '2026-11-02'].includes(f.salonDate))).toBe(false);
  });

  it('FRD-04 canHold: still free and not held yet, even within the minimum notice (OD-17 B); the server decides', async () => {
    await bookAndCancel('2026-11-06T11:00'); // far ahead: can hold
    await bookAndCancel('2026-11-07T10:00');
    const hold = await keyed('/holds', { serviceId: String(fx.services.STY._id), startAt: tt('2026-11-07T10:00').toISOString() });
    expect(hold.status).toBe(201);
    // inside the 12 h notice: Mon 2 Nov 13:00, cancelled now (T0 08:00)
    await cancelledRow({ startLocal: '2026-11-02T13:00', cancelledAt: T0 });
    const res = await owner('get', '/freed');
    const by = Object.fromEntries(res.body.data.map((f) => [f.salonDate, f]));
    expect(by['2026-11-06'].canHold).toBe(true);
    expect(by['2026-11-07'].canHold).toBe(false); // already held
    expect(by['2026-11-02'].stillFree).toBe(true);
    expect(by['2026-11-02'].canHold).toBe(true); // within the notice: holds skip it (OD-17 B)
  });

  it('owner only and strict', async () => {
    expect((await request(app).get('/api/v1/admin/freed').set('x-test-user', clerkIdOf('RET'))).status).toBe(403);
    expect((await owner('get', '/freed?x=1')).status).toBe(400);
  });
});

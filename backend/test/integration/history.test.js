import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp, OWNER } from '../support/buildApp.js';
import { startDb } from '../support/db.js';
import { seedFixtures, clerkIdOf, U_NONE } from '../support/seed.js';
import { T0, HOUR, tt } from '../support/fixtures.js';

const DAY = 24 * HOUR;

let ctx;
let fx;
let app;
let clock;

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

async function insertAppointment(name, startAt, { status = 'completed', minutes = 60 } = {}) {
  const endAt = new Date(startAt.getTime() + minutes * 60_000);
  const sty = fx.services.STY;
  return ctx.models.Appointment.create({
    clientId: fx.clients[name]._id,
    service: { serviceId: sty._id, name: sty.name, durationMinutes: minutes, bufferAfterMinutes: 15, priceCents: sty.priceCents, currency: 'TTD', serviceVersion: 1 },
    startAt,
    endAt,
    blockEndAt: new Date(endAt.getTime() + 15 * 60_000),
    salonDate: startAt.toISOString().slice(0, 10),
    timezone: 'America/Port_of_Spain',
    status,
    source: 'admin',
    createdBy: { actorType: 'owner', clerkUserId: OWNER },
    createdAt: new Date(startAt.getTime() - 7 * DAY),
    updatedAt: new Date(startAt.getTime() - 7 * DAY),
  });
}

const mine = (name, query = '') => request(app).get(`/api/v1/me/appointments${query}`).set('x-test-user', clerkIdOf(name));
const ownerList = (name, query = '') => request(app).get(`/api/v1/admin/clients/${fx.clients[name]._id}/appointments${query}`).set('x-test-user', OWNER);

// Returns ids newest first
async function seedPast(name, n) {
  const ids = [];
  for (let i = 1; i <= n; i += 1) ids.push(String((await insertAppointment(name, new Date(T0.getTime() - i * DAY))).id));
  return ids;
}

describe('appointment history (HIS)', () => {
  it('HIS-01 pages of past are newest first, only the caller\'s, and stable when a record is inserted mid-way', async () => {
    const ret = await seedPast('RET', 25);
    await seedPast('RET2', 5);
    const p1 = await mine('RET', '?scope=past&limit=10');
    expect(p1.status, JSON.stringify(p1.body)).toBe(200);
    expect(p1.body.data.map((a) => a.id)).toEqual(ret.slice(0, 10));
    expect(p1.body.nextCursor).toBeTruthy();

    // A new past record lands between the pages
    await insertAppointment('RET', new Date(T0.getTime() - 12 * HOUR));

    const p2 = await mine('RET', `?scope=past&limit=10&cursor=${p1.body.nextCursor}`);
    expect(p2.body.data.map((a) => a.id)).toEqual(ret.slice(10, 20));
    const p3 = await mine('RET', `?scope=past&limit=10&cursor=${p2.body.nextCursor}`);
    expect(p3.body.data.map((a) => a.id)).toEqual(ret.slice(20));
    expect(p3.body.nextCursor).toBeNull();
  });

  it('HIS-01c pages are 10/10/5 for 25 records', async () => {
    await seedPast('RET', 25);
    await seedPast('RET2', 5);
    const sizes = [];
    let cursor = '';
    do {
      const res = await mine('RET', `?scope=past&limit=10${cursor}`);
      sizes.push(res.body.data.length);
      cursor = res.body.nextCursor ? `&cursor=${res.body.nextCursor}` : null;
    } while (cursor);
    expect(sizes).toEqual([10, 10, 5]);
  });

  it('HIS-01b an appointment in progress is upcoming, not past', async () => {
    const a = await insertAppointment('RET', new Date(T0.getTime() - 30 * 60_000), { status: 'confirmed' });
    const up = await mine('RET', '?scope=upcoming');
    const past = await mine('RET', '?scope=past');
    expect(up.body.data.map((x) => x.id)).toEqual([String(a.id)]);
    expect(past.body.data).toEqual([]);
  });

  it('upcoming is oldest first; a user with no client record gets an empty list', async () => {
    const later = await insertAppointment('RET', new Date(T0.getTime() + 3 * DAY), { status: 'confirmed' });
    const sooner = await insertAppointment('RET', new Date(T0.getTime() + 1 * DAY), { status: 'confirmed' });
    const res = await mine('RET', '?scope=upcoming');
    expect(res.body.data.map((x) => x.id)).toEqual([String(sooner.id), String(later.id)]);
    const none = await request(app).get('/api/v1/me/appointments?scope=past').set('x-test-user', U_NONE);
    expect(none.status).toBe(200);
    expect(none.body).toEqual({ data: [], nextCursor: null });
  });

  it('HIS-02 from > to, more than 366 days and an invalid date are 400', async () => {
    for (const [query, path] of [
      ['from=2026-11-10&to=2026-11-01', 'to'],
      ['from=2025-01-01&to=2026-01-02', 'to'],
      ['from=2026-13-01', 'from'],
    ]) {
      const res = await mine('RET', `?scope=past&${query}`);
      expect(res.status, query).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
      expect(res.body.error.details.fields.map((f) => f.path)).toContain(path);
    }
    const ok = await mine('RET', '?scope=past&from=2025-11-01&to=2026-11-01');
    expect(ok.status).toBe(200);
  });

  it('HIS-02b an appointment at 23:30 local on the last day is included by to=that day', async () => {
    const a = await insertAppointment('RET', tt('2026-10-30T23:30'));
    const hit = await mine('RET', '?scope=past&from=2026-10-30&to=2026-10-30');
    expect(hit.body.data.map((x) => x.id)).toEqual([String(a.id)]);
    const miss = await mine('RET', '?scope=past&from=2026-10-31&to=2026-10-31');
    expect(miss.body.data).toEqual([]);
  });

  it('HIS-01d rows sharing one startAt page in (startAt, _id) order without gaps or repeats, both directions', async () => {
    for (const [scope, sign, sortDir] of [['upcoming', 1, 1], ['past', -1, -1]]) {
      await ctx.reset();
      fx = await seedFixtures(ctx.models);
      const shared = new Date(T0.getTime() + sign * 3 * DAY);
      const rows = [];
      rows.push(await insertAppointment('RET', new Date(T0.getTime() + sign * 1 * DAY), { status: 'cancelled' }));
      for (let i = 0; i < 5; i += 1) rows.push(await insertAppointment('RET', shared, { status: 'cancelled' }));
      rows.push(await insertAppointment('RET', new Date(T0.getTime() + sign * 5 * DAY), { status: 'cancelled' }));
      const expected = rows
        .map((r) => ({ id: String(r.id), at: r.startAt.getTime() }))
        .sort((x, y) => sortDir * (x.at - y.at || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0)))
        .map((r) => r.id);
      const seen = [];
      let cursor = '';
      do {
        const res = await mine('RET', `?scope=${scope}&status=cancelled&limit=2${cursor}`);
        expect(res.status, JSON.stringify(res.body)).toBe(200);
        seen.push(...res.body.data.map((x) => x.id));
        cursor = res.body.nextCursor ? `&cursor=${res.body.nextCursor}` : null;
      } while (cursor);
      expect(seen, scope).toEqual(expected);
    }
  });

  it('HIS-03c a cursor is bound to scope, from, to and the client', async () => {
    for (let i = 1; i <= 4; i += 1) await insertAppointment('RET', new Date(T0.getTime() - i * DAY));
    for (let i = 1; i <= 4; i += 1) await insertAppointment('RET2', new Date(T0.getTime() - i * DAY));
    const base = '?scope=past&from=2026-10-01&to=2026-11-01&limit=2';
    const p1 = await mine('RET', base);
    const cursor = p1.body.nextCursor;
    expect(cursor).toBeTruthy();
    expect((await mine('RET', `${base}&cursor=${cursor}`)).status).toBe(200);
    for (const other of [
      '?scope=upcoming&from=2026-10-01&to=2026-11-01&limit=2',
      '?scope=past&from=2026-10-02&to=2026-11-01&limit=2',
      '?scope=past&from=2026-10-01&to=2026-11-02&limit=2',
    ]) {
      const res = await mine('RET', `${other}&cursor=${cursor}`);
      expect(res.status, other).toBe(400);
      expect(res.body.error.details.fields[0].path).toBe('cursor');
    }
    const stolen = await mine('RET2', `${base}&cursor=${cursor}`);
    expect(stolen.status).toBe(400);
    expect(stolen.body.error.details.fields[0].path).toBe('cursor');
  });

  it('HIS-03 limit=101 is 400', async () => {
    const res = await mine('RET', '?scope=past&limit=101');
    expect(res.status).toBe(400);
  });

  it('HIS-03b a cursor issued under a status filter is rejected without it', async () => {
    for (let i = 1; i <= 3; i += 1) await insertAppointment('RET', new Date(T0.getTime() - i * DAY), { status: 'cancelled' });
    const p1 = await mine('RET', '?scope=past&status=cancelled&limit=2');
    expect(p1.body.nextCursor).toBeTruthy();
    const res = await mine('RET', `?scope=past&limit=2&cursor=${p1.body.nextCursor}`);
    expect(res.status).toBe(400);
    expect(res.body.error.details.fields[0].path).toBe('cursor');
  });

  it('CAN-03 list canCancel and cancellableUntil match the detail route', async () => {
    const res = await request(app)
      .post('/api/v1/me/appointments')
      .set('x-test-user', clerkIdOf('RET'))
      .set('Idempotency-Key', randomUUID())
      .send({ serviceId: String(fx.services.STY._id), startAt: tt('2026-11-20T10:00').toISOString() });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    for (const [offset, expected] of [[10 * HOUR, true], [49 * HOUR, false]]) {
      clock.set(T0.getTime() + offset);
      const list = await mine('RET', '?scope=upcoming');
      const detail = await request(app).get(`/api/v1/me/appointments/${res.body.id}`).set('x-test-user', clerkIdOf('RET'));
      expect(list.body.data).toHaveLength(1);
      expect(list.body.data[0].canCancel).toBe(detail.body.canCancel);
      expect(list.body.data[0].cancellableUntil).toBe(detail.body.cancellableUntil);
      expect(list.body.data[0].canCancel).toBe(expected);
    }
  });

  it('owner client history returns the admin shape; an unknown client is 404', async () => {
    await insertAppointment('RET', new Date(T0.getTime() - DAY));
    const res = await ownerList('RET', '?scope=past');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toHaveProperty('ownerNotes');
    await ctx.models.Client.updateOne({ _id: fx.clients.RET2._id }, { mergedIntoId: fx.clients.RET._id });
    expect((await ownerList('RET2', '?scope=past')).status).toBe(404);
    const unknown = await request(app).get('/api/v1/admin/clients/aaaaaaaaaaaaaaaaaaaaaaaa/appointments?scope=past').set('x-test-user', OWNER);
    expect(unknown.status).toBe(404);
  });
});

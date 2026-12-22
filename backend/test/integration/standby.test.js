import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp } from '../support/buildApp.js';
import { startDb } from '../support/db.js';
import { seedFixtures, clerkIdOf } from '../support/seed.js';
import { expectError, bookingHttp } from '../support/bookingHttp.js';
import { OWNER } from '../support/buildApp.js';
import { T0 } from '../support/fixtures.js';

const API = '/api/v1';
const FRI = '2026-11-20';
let ctx;
let fx;
let env;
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
  env = await buildBookingApp(ctx, { clock });
});

const join = (name, service, preferredDate, extra = {}, key = randomUUID()) =>
  request(env.app)
    .post(`${API}/me/standby`)
    .set('x-test-user', clerkIdOf(name))
    .set('Idempotency-Key', key)
    .send({ serviceId: String(fx.services[service]._id), preferredDate, ...extra });
const list = (name) => request(env.app).get(`${API}/me/standby`).set('x-test-user', clerkIdOf(name));
const leave = (name, id) => request(env.app).delete(`${API}/me/standby/${id}`).set('x-test-user', clerkIdOf(name));

describe('customer standby', () => {
  it('SBY-01: an approved client joins; removeAt is 48 h before the preferred day starts', async () => {
    const res = await join('RET', 'STY', FRI, { note: 'Any time' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({ serviceId: String(fx.services.STY._id), preferredDate: FRI, status: 'waiting', note: 'Any time' });
    const stored = await ctx.models.StandbyEntry.findById(res.body.id).lean();
    expect(stored.removeAt.toISOString()).toBe('2026-11-18T04:00:00.000Z');
    expect(stored.addedBy).toBe('client');
    expect(stored.serviceName).toBe('Service STY');
    expect((await list('RET')).body.data.map((e) => e.id)).toEqual([res.body.id]);
  });

  // Step D, idea 18 (01 §3.29): a client may say which part of the day suits them, so Teion phones the right people
  it('SBY-13: partOfDay is stored and shown; it defaults to any; other values are refused', async () => {
    const morning = await join('RET', 'STY', FRI, { partOfDay: 'morning' });
    expect(morning.status, JSON.stringify(morning.body)).toBe(201);
    expect(morning.body.partOfDay).toBe('morning');
    expect((await ctx.models.StandbyEntry.findById(morning.body.id).lean()).partOfDay).toBe('morning');
    const plain = await join('RET', 'WIG', FRI);
    expect(plain.body.partOfDay).toBe('any');
    expect((await list('RET')).body.data.map((e) => e.partOfDay).sort()).toEqual(['any', 'morning'])
    const bad = await join('RET', 'MKO', FRI, { partOfDay: 'evening' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('SBY-01b: the customer shape carries removeAt (F5-L)', async () => {
    const res = await join('RET', 'STY', FRI);
    expect(res.body.removeAt).toBe('2026-11-18T04:00:00.000Z');
    expect((await list('RET')).body.data[0].removeAt).toBe('2026-11-18T04:00:00.000Z');
  });

  it('SBY-02: too late, past and beyond the horizon are rejected', async () => {
    expectError(await join('RET', 'STY', '2026-11-04'), 422, 'STANDBY_TOO_LATE');
    const past = await join('RET', 'STY', '2026-11-01');
    expect(past.status).toBe(400);
    expect(past.body.error.code).toBe('VALIDATION_FAILED');
    expect(JSON.stringify(past.body)).toContain('preferredDate');
    expectError(await join('RET', 'STY', '2027-03-01'), 422, 'OUTSIDE_BOOKING_HORIZON');
  });

  it('SBY-03: the same service and date again is a conflict', async () => {
    expect((await join('RET', 'STY', FRI)).status).toBe(201);
    expectError(await join('RET', 'STY', FRI), 409, 'STANDBY_EXISTS');
  });

  it('SBY-04: new clients may join, others may not, and 3 active is the cap', async () => {
    expect((await join('NEW', 'STY', FRI)).status).toBe(201);
    for (const name of ['PEN', 'SUS']) {
      const res = await join(name, 'STY', FRI);
      expectError(res, 403, 'CLIENT_NOT_APPROVED');
    }
    expect((await join('RET', 'STY', '2026-11-20')).status).toBe(201);
    expect((await join('RET', 'WIG', '2026-11-20')).status).toBe(201);
    expect((await join('RET', 'MKO', '2026-11-20')).status).toBe(201);
    const fourth = await join('RET', 'Z60', '2026-11-20');
    expectError(fourth, 409, 'LIMIT_REACHED');
    expect(fourth.body.error.details).toMatchObject({ limit: 'max_standby' });
  });

  it('SBY-05/06: entries vanish exactly at removeAt', async () => {
    expect((await join('RET', 'STY', FRI)).status).toBe(201);
    const removeAt = new Date('2026-11-18T04:00:00Z');
    clock.set(new Date(removeAt.getTime() - 1));
    expect((await list('RET')).body.data).toHaveLength(1);
    clock.set(removeAt);
    expect((await list('RET')).body.data).toHaveLength(0);
  });

  it('SBY-07: another client\'s entry is a 404 and stays waiting', async () => {
    const res = await join('RET2', 'STY', FRI);
    expectError(await leave('RET', res.body.id), 404, 'NOT_FOUND');
    expect((await ctx.models.StandbyEntry.findById(res.body.id).lean()).status).toBe('waiting');
  });

  it('the owner of an entry can leave it once, then it is no longer waiting', async () => {
    const res = await join('RET', 'STY', FRI);
    expect((await leave('RET', res.body.id)).status).toBe(204);
    expect((await ctx.models.StandbyEntry.findById(res.body.id).lean()).status).toBe('removed');
    expectError(await leave('RET', res.body.id), 409, 'INVALID_STATE_TRANSITION');
    expect((await list('RET')).body.data).toHaveLength(0);
  });

  it('SBY-11: responses carry no other client id or any phone', async () => {
    const other = await join('RET2', 'STY', FRI);
    const mine = await join('RET', 'WIG', FRI);
    const mineTexts = [JSON.stringify(mine.body), JSON.stringify((await list('RET')).body)];
    for (const text of mineTexts) {
      expect(text).not.toContain(String(fx.clients.RET2._id));
      expect(text).not.toContain(other.body.id);
      expect(text).not.toMatch(/phone|\+1868/i);
    }
    const theirTexts = [JSON.stringify(other.body), JSON.stringify((await list('RET2')).body)];
    for (const text of theirTexts) {
      expect(text).not.toContain(String(fx.clients.RET._id));
      expect(text).not.toContain(mine.body.id);
      expect(text).not.toMatch(/phone|\+1868/i);
    }
    const removal = await leave('RET', mine.body.id);
    expect(removal.status).toBe(204);
    expect(removal.text).toBe('');
  });

  it('an archived service is unavailable', async () => {
    expectError(await join('RET', 'ARC', FRI), 422, 'SERVICE_UNAVAILABLE');
  });

  it.each([
    ['missing', undefined],
    ['not a UUID', 'not-a-uuid'],
  ])('an Idempotency-Key that is %s is a 400 and creates nothing', async (_label, key) => {
    const req = request(env.app).post(`${API}/me/standby`).set('x-test-user', clerkIdOf('RET'));
    if (key) req.set('Idempotency-Key', key);
    const res = await req.send({ serviceId: String(fx.services.STY._id), preferredDate: FRI });
    expectError(res, 400, 'VALIDATION_FAILED');
    expect(res.body.error.details.fields).toEqual([expect.objectContaining({ location: 'header', path: 'Idempotency-Key' })]);
    expect(await ctx.models.StandbyEntry.countDocuments()).toBe(0);
  });

  it('a user with no client record gets CLIENT_NOT_APPROVED', async () => {
    const res = await request(env.app).post(`${API}/me/standby`).set('x-test-user', 'user_none').set('Idempotency-Key', randomUUID()).send({ serviceId: String(fx.services.STY._id), preferredDate: FRI });
    expectError(res, 403, 'CLIENT_NOT_APPROVED');
  });
});

describe('owner standby', () => {
  const adminList = (query = '') => request(env.app).get(`${API}/admin/standby${query}`).set('x-test-user', OWNER);
  const candidates = (id) => request(env.app).get(`${API}/admin/appointments/${id}/standby-candidates`).set('x-test-user', OWNER);
  const ownerAdd = (name, service, preferredDate, key = randomUUID()) =>
    request(env.app)
      .post(`${API}/admin/standby`)
      .set('x-test-user', OWNER)
      .set('Idempotency-Key', key)
      .send({ clientId: String(fx.clients[name]._id), serviceId: String(fx.services[service]._id), preferredDate });

  it('SBY-08: candidates for a freed slot are the matching waiting entries, oldest first, with phones', async () => {
    const http = bookingHttp(() => ({ app: env.app, fx }));
    const first = await join('RET', 'STY', FRI);
    clock.set(new Date(T0.getTime() + 1000));
    await join('RET', 'WIG', FRI);
    clock.set(new Date(T0.getTime() + 2000));
    const second = await join('RET2', 'STY', FRI);
    clock.set(T0);
    const appt = await http.ok(http.ownerBook('WALK', 'STY', `${FRI}T10:00`));
    await http.ok(http.ownerCancel(appt.id), 200);

    const res = await candidates(appt.id);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data.map((e) => e.id)).toEqual([first.body.id, second.body.id]);
    expect(res.body.data[0].client).toEqual({ id: String(fx.clients.RET._id), firstName: 'RET', lastName: 'Client', phone: fx.clients.RET.phone, status: 'approved' });
    expect(res.body.data[1].client.phone).toBe(fx.clients.RET2.phone);
    expect(res.body.data[0]).toMatchObject({ addedBy: 'client', appointmentId: null, serviceId: String(fx.services.STY._id) });
  });

  it('SBY-14: candidates match the part of the day of the freed slot (before 12:00 is morning); any always matches', async () => {
    const http = bookingHttp(() => ({ app: env.app, fx }));
    const morning = await join('RET', 'STY', FRI, { partOfDay: 'morning' });
    clock.set(new Date(T0.getTime() + 1000));
    const afternoon = await join('RET2', 'STY', FRI, { partOfDay: 'afternoon' });
    clock.set(new Date(T0.getTime() + 2000));
    const any = await join('NEW', 'STY', FRI);
    clock.set(T0);
    const am = await http.ok(http.ownerBook('WALK', 'STY', `${FRI}T10:00`));
    const pm = await http.ok(http.ownerBook('WALK', 'STY', `${FRI}T14:00`));
    expect((await candidates(am.id)).body.data.map((e) => e.id)).toEqual([morning.body.id, any.body.id]);
    expect((await candidates(pm.id)).body.data.map((e) => e.id)).toEqual([afternoon.body.id, any.body.id]);
    expect((await candidates(am.id)).body.data[0].partOfDay).toBe('morning');
  });

  it('candidates: a missing appointment is a 404', async () => {
    expectError(await candidates('0123456789abcdef01234567'), 404, 'NOT_FOUND');
  });

  it('lists waiting entries oldest first with filters and pages', async () => {
    const a = await join('RET', 'STY', FRI);
    clock.set(new Date(T0.getTime() + 1000));
    const b = await join('RET2', 'WIG', FRI);
    clock.set(new Date(T0.getTime() + 2000));
    const c = await join('NEW', 'STY', '2026-11-27');
    clock.set(T0);

    const all = await adminList();
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    expect(all.body.data.map((e) => e.id)).toEqual([a.body.id, b.body.id, c.body.id]);
    expect(all.body.nextCursor).toBeNull();

    const sty = await adminList(`?serviceId=${fx.services.STY._id}`);
    expect(sty.body.data.map((e) => e.id)).toEqual([a.body.id, c.body.id]);
    const range = await adminList('?dateFrom=2026-11-21&dateTo=2026-11-30');
    expect(range.body.data.map((e) => e.id)).toEqual([c.body.id]);

    const page1 = await adminList('?limit=2');
    expect(page1.body.data.map((e) => e.id)).toEqual([a.body.id, b.body.id]);
    expect(page1.body.nextCursor).toEqual(expect.any(String));
    const page2 = await adminList(`?limit=2&cursor=${page1.body.nextCursor}`);
    expect(page2.body.data.map((e) => e.id)).toEqual([c.body.id]);
    expect(page2.body.nextCursor).toBeNull();
    expect((await adminList(`?status=removed&cursor=${page1.body.nextCursor}`)).status).toBe(400);

    await leave('RET', a.body.id);
    expect((await adminList('?status=removed')).body.data.map((e) => e.id)).toEqual([a.body.id]);
    expect((await adminList()).body.data.map((e) => e.id)).toEqual([b.body.id, c.body.id]);
  });

  it('SBY-05 (admin): an entry is absent from the owner list at removeAt', async () => {
    expect((await join('RET', 'STY', FRI)).status).toBe(201);
    const removeAt = new Date('2026-11-18T04:00:00Z');
    clock.set(new Date(removeAt.getTime() - 1));
    expect((await adminList()).body.data).toHaveLength(1);
    clock.set(removeAt);
    expect((await adminList()).body.data).toHaveLength(0);
  });

  it('owner add: 201, addedBy owner, one audit row; same rules apply', async () => {
    const res = await ownerAdd('WALK', 'STY', FRI);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({ addedBy: 'owner', preferredDate: FRI, status: 'waiting', client: { id: String(fx.clients.WALK._id), phone: fx.clients.WALK.phone } });
    expect(await ctx.models.AuditLog.countDocuments({ action: 'standby.owner_add', entityId: res.body.id })).toBe(1);
    expectError(await ownerAdd('WALK', 'STY', FRI), 409, 'STANDBY_EXISTS');
    expectError(await ownerAdd('PEN', 'STY', FRI), 403, 'CLIENT_NOT_APPROVED');
    expectError(await ownerAdd('WALK', 'STY', '2026-11-04'), 422, 'STANDBY_TOO_LATE');
  });

  it('owner add replays the same response for the same idempotency key', async () => {
    const key = randomUUID();
    const one = await ownerAdd('WALK', 'WIG', FRI, key);
    const two = await ownerAdd('WALK', 'WIG', FRI, key);
    expect(two.status).toBe(201);
    expect(two.body.id).toBe(one.body.id);
    expect(await ctx.models.StandbyEntry.countDocuments()).toBe(1);
  });

  it('owner remove: 200 with the removed entry and one audit row', async () => {
    const created = await join('RET', 'STY', FRI);
    const res = await request(env.app).delete(`${API}/admin/standby/${created.body.id}`).set('x-test-user', OWNER);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ id: created.body.id, status: 'removed' });
    expect(await ctx.models.AuditLog.countDocuments({ action: 'standby.owner_remove', entityId: res.body.id })).toBe(1);
    const again = await request(env.app).delete(`${API}/admin/standby/${created.body.id}`).set('x-test-user', OWNER);
    expectError(again, 409, 'INVALID_STATE_TRANSITION');
    expectError(await request(env.app).delete(`${API}/admin/standby/0123456789abcdef01234567`).set('x-test-user', OWNER), 404, 'NOT_FOUND');
  });

  it('SBY-12: a customer cannot use the owner routes', async () => {
    const id = '0123456789abcdef01234567';
    const as = (r) => r.set('x-test-user', clerkIdOf('RET'));
    expectError(await as(request(env.app).get(`${API}/admin/standby`)), 403, 'FORBIDDEN');
    expectError(await as(request(env.app).get(`${API}/admin/appointments/${id}/standby-candidates`)), 403, 'FORBIDDEN');
    expectError(await as(request(env.app).post(`${API}/admin/standby`)).set('Idempotency-Key', randomUUID()).send({}), 403, 'FORBIDDEN');
    expectError(await as(request(env.app).delete(`${API}/admin/standby/${id}`)), 403, 'FORBIDDEN');
  });

  describe('sweep', () => {
    const overdue = (extra = {}) =>
      ctx.models.StandbyEntry.create({
        clientId: fx.clients.RET._id,
        serviceId: fx.services.STY._id,
        serviceName: 'Service STY',
        preferredDate: FRI,
        removeAt: new Date(T0.getTime() - 1),
        status: 'waiting',
        addedBy: 'client',
        ...extra,
      });

    it('marks overdue waiting entries expired, once', async () => {
      const entry = await overdue();
      expect(await env.standby.sweep()).toEqual({ expired: 1 });
      expect((await ctx.models.StandbyEntry.findById(entry._id).lean()).status).toBe('expired');
      expect(await env.standby.sweep()).toEqual({ expired: 0 });
    });

    it('SBY-05b before the sweep, the owner list shows an overdue entry as expired, not waiting', async () => {
      const entry = await overdue();
      const expired = await adminList('?status=expired');
      expect(expired.status, JSON.stringify(expired.body)).toBe(200);
      expect(expired.body.data.map((e) => ({ id: e.id, status: e.status }))).toEqual([{ id: String(entry._id), status: 'expired' }]);
      const waiting = await adminList('?status=waiting');
      expect(waiting.body.data).toEqual([]);
    });

    it('the expired list pages with a cursor and mixes stored and overdue entries', async () => {
      await overdue({ preferredDate: '2026-11-20' });
      await overdue({ preferredDate: '2026-11-21', status: 'expired' });
      await overdue({ preferredDate: '2026-11-22' });
      const first = await adminList('?status=expired&limit=2');
      expect(first.body.data).toHaveLength(2);
      expect(first.body.nextCursor).toBeTruthy();
      const second = await adminList(`?status=expired&limit=2&cursor=${encodeURIComponent(first.body.nextCursor)}`);
      expect(second.body.data).toHaveLength(1);
      expect([...first.body.data, ...second.body.data].every((e) => e.status === 'expired')).toBe(true);
    });
  });
});

// Follow-up D (BE-G): no standby on a day the salon is closed all day
describe('standby on a closed day (SBY-16)', () => {
  const closeDay = (from, to) => ctx.models.Closure.create({ startAt: new Date(from), endAt: new Date(to), publicLabel: '', reason: '', createdBy: { clerkUserId: OWNER } });

  it('SBY-16 a client or the owner joining for a whole closed day gets 422 DAY_CLOSED; a part-day closure still allows it', async () => {
    await closeDay('2026-11-20T04:00:00.000Z', '2026-11-21T04:00:00.000Z');
    const refused = await join('RET', 'STY', FRI);
    expectError(refused, 422, 'DAY_CLOSED');
    expect(refused.body.error.message).toBe("Teion's Salon is closed that day. Choose another day.");
    const owner = await request(env.app)
      .post(`${API}/admin/standby`)
      .set('x-test-user', OWNER)
      .set('Idempotency-Key', randomUUID())
      .send({ clientId: String(fx.clients.RET._id), serviceId: String(fx.services.STY._id), preferredDate: FRI });
    expectError(owner, 422, 'DAY_CLOSED');
    await closeDay('2026-11-21T13:00:00.000Z', '2026-11-21T16:00:00.000Z');
    expect((await join('RET', 'STY', '2026-11-21')).status).toBe(201);
  });

  it('SBY-17 a weekday with no opening hours gets 422 DAY_CLOSED too, for a client and for the owner', async () => {
    const TUE = '2026-11-17';
    expectError(await join('RET', 'STY', TUE), 422, 'DAY_CLOSED');
    const owner = await request(env.app)
      .post(`${API}/admin/standby`)
      .set('x-test-user', OWNER)
      .set('Idempotency-Key', randomUUID())
      .send({ clientId: String(fx.clients.RET._id), serviceId: String(fx.services.STY._id), preferredDate: TUE });
    expectError(owner, 422, 'DAY_CLOSED');
    expect(await ctx.models.StandbyEntry.countDocuments()).toBe(0);
  });

  it('SBY-17 once Teion opens that weekday, clients can wait for it', async () => {
    await ctx.models.OpeningHours.updateOne({ weekday: 2 }, { $set: { intervals: [{ start: '09:00', end: '17:00' }] } });
    expect((await join('RET', 'STY', '2026-11-17')).status).toBe(201);
  });
});

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import mongoose from 'mongoose';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp, OWNER } from '../support/buildApp.js';
import { startDb } from '../support/db.js';
import { seedFixtures, clerkIdOf } from '../support/seed.js';
import { bookingHttp, expectError } from '../support/bookingHttp.js';
import { T0, MINUTE, tt } from '../support/fixtures.js';

let ctx;
let fx;
let app;
let booking;
let clock;
const http = bookingHttp(() => ({ app, fx }));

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
  ({ app, booking } = await buildBookingApp(ctx, { clock }));
}
beforeEach(() => setup());

const hold = (service, localStart, body = {}, user = OWNER) =>
  request(app)
    .post('/api/v1/admin/holds')
    .set('x-test-user', user)
    .set('Idempotency-Key', randomUUID())
    .send({ serviceId: String(fx.services[service]._id), startAt: tt(localStart).toISOString(), ...body });
const extend = (id) => request(app).post(`/api/v1/admin/holds/${id}/extend`).set('x-test-user', OWNER).send({});
const release = (id) => request(app).post(`/api/v1/admin/holds/${id}/release`).set('x-test-user', OWNER).send({});
const activeHolds = () => request(app).get('/api/v1/admin/holds?active=true').set('x-test-user', OWNER);

const count = (model, filter = {}) => ctx.models[model].countDocuments(filter);
const claimsOf = (holderId) => ctx.models.SlotClaim.find({ holderId }).sort({ slotStart: 1 }).lean();
const times = (claims) => claims.map((c) => c.slotStart.toISOString().slice(11, 16));
const plus = (minutes) => new Date(T0.getTime() + minutes * MINUTE).toISOString();

describe('owner holds (HLD)', () => {
  it('a holdId for a different time is refused (400 on holdId); that hold and its claims stay untouched', async () => {
    const { hold: h } = await http.ok(hold('STY', '2026-11-04T10:00'));
    const res = await http.ownerBook('RET', 'STY', '2026-11-05T14:00', { holdId: h.id });
    expectError(res, 400, 'VALIDATION_FAILED');
    expect(res.body.error.details.fields).toEqual([expect.objectContaining({ location: 'body', path: 'holdId' })]);
    expect((await ctx.models.OwnerHold.findById(h.id).lean()).status).toBe('active');
    expect(times(await claimsOf(h.id))).toEqual(['14:00', '14:15', '14:30', '14:45', '15:00']);
    expect(await count('Appointment')).toBe(0);
  });

  it('HLD-01 the owner holds STY WED 10:00 → 201 with owner_hold claims expiring with it; a customer then gets 409', async () => {
    const { hold: h } = await http.ok(hold('STY', '2026-11-04T10:00'));
    expect(h).toEqual({
      id: expect.any(String),
      startAt: '2026-11-04T14:00:00.000Z',
      blockEndAt: '2026-11-04T15:15:00.000Z',
      serviceId: String(fx.services.STY._id),
      status: 'active',
      expiresAt: plus(20),
      extendedOnce: false,
    });
    const claims = await claimsOf(h.id);
    expect(times(claims)).toEqual(['14:00', '14:15', '14:30', '14:45', '15:00']);
    expect(claims.every((c) => c.holderType === 'owner_hold' && c.expiresAt.toISOString() === plus(20))).toBe(true);
    expect(await count('AuditLog', { action: 'hold.create', entityType: 'hold' })).toBe(1);

    expectError(await http.customerBook('RET', 'STY', '2026-11-04T10:00'), 409, 'SLOT_UNAVAILABLE');
  });

  it('HLD-02 the owner books with holdId: hold converted; the same claim documents (same _ids) now belong to the appointment', async () => {
    const { hold: h } = await http.ok(hold('STY', '2026-11-04T10:00'));
    const before = (await claimsOf(h.id)).map((c) => String(c._id));

    const appt = await http.ok(http.ownerBook('RET', 'STY', '2026-11-04T10:00', { holdId: h.id }));
    const stored = await ctx.models.OwnerHold.findById(h.id).lean();
    expect(stored).toMatchObject({ status: 'converted' });
    expect(String(stored.appointmentId)).toBe(appt.id);

    const after = await claimsOf(appt.id);
    expect(after.map((c) => String(c._id))).toEqual(before);
    expect(after.every((c) => c.holderType === 'appointment' && c.expiresAt === null)).toBe(true);
    expect(await count('SlotClaim')).toBe(5);
  });

  it('conversion with a longer service keeps the held claims and inserts the missing ones', async () => {
    const { hold: h } = await http.ok(hold('STY', '2026-11-04T10:00')); // 10:00–11:15
    const before = (await claimsOf(h.id)).map((c) => String(c._id));

    const appt = await http.ok(http.ownerBook('RET', 'WIG', '2026-11-04T10:00', { holdId: h.id })); // 10:00–12:15
    const after = await claimsOf(appt.id);
    expect(times(after)).toEqual(['14:00', '14:15', '14:30', '14:45', '15:00', '15:15', '15:30', '15:45', '16:00']);
    expect(after.slice(0, 5).map((c) => String(c._id))).toEqual(before);
    expect(await count('SlotClaim')).toBe(9);
  });

  it('conversion with a shorter service deletes the held claims outside the new block', async () => {
    const { hold: h } = await http.ok(hold('WIG', '2026-11-04T10:00')); // 10:00–12:15
    const appt = await http.ok(http.ownerBook('RET', 'STY', '2026-11-04T10:00', { holdId: h.id })); // 10:00–11:15
    expect(times(await claimsOf(appt.id))).toEqual(['14:00', '14:15', '14:30', '14:45', '15:00']);
    expect(await count('SlotClaim')).toBe(5);
  });

  it('HLD-03 holding a booked time → 409 SLOT_UNAVAILABLE; no hold document', async () => {
    await http.ok(http.customerBook('RET', 'STY', '2026-11-04T10:00'));
    expectError(await hold('STY', '2026-11-04T10:00'), 409, 'SLOT_UNAVAILABLE');
    expect(await count('OwnerHold')).toBe(0);
  });

  it('a hold over a closure → 409 SLOT_UNAVAILABLE', async () => {
    await request(app)
      .post('/api/v1/admin/closures')
      .set('x-test-user', OWNER)
      .set('Idempotency-Key', randomUUID())
      .send({ startAt: tt('2026-11-04T09:00').toISOString(), endAt: tt('2026-11-04T12:00').toISOString() })
      .expect(201);
    expectError(await hold('STY', '2026-11-04T10:00'), 409, 'SLOT_UNAVAILABLE');
    expect(await count('OwnerHold')).toBe(0);
  });

  it('holds follow the booking rules (closed day → 422) and take no overrides (400)', async () => {
    expectError(await hold('STY', '2026-11-03T10:00'), 422, 'OUTSIDE_OPENING_HOURS'); // Tuesday
    expectError(await hold('STY', '2026-11-04T10:00', { overrides: [{ rule: 'INSUFFICIENT_NOTICE', reason: 'x' }] }), 400, 'VALIDATION_FAILED');
  });

  it('OD17-03 a hold may start within the minimum notice (Mon 13:00 at Mon 08:00), never in the past', async () => {
    const { hold: h } = await http.ok(hold('STY', '2026-11-02T13:00'));
    expect(h).toMatchObject({ status: 'active', startAt: '2026-11-02T17:00:00.000Z' });
    expectError(await hold('STY', '2026-11-02T07:30'), 422, 'SLOT_IN_PAST');
  });

  it('OD17-04 converting an active hold within the notice needs no override; another time or no hold still does', async () => {
    const { hold: h } = await http.ok(hold('STY', '2026-11-02T13:00'));
    clock.set(plus(10));
    expectError(await http.ownerBook('RET', 'STY', '2026-11-02T13:30', { holdId: h.id }), 422, 'INSUFFICIENT_NOTICE');
    expectError(await http.ownerBook('RET', 'STY', '2026-11-02T15:00'), 422, 'INSUFFICIENT_NOTICE');
    const appt = await http.ok(http.ownerBook('RET', 'STY', '2026-11-02T13:00', { holdId: h.id }));
    expect((await ctx.models.Appointment.findById(appt.id).lean()).policyOverrides).toEqual([]);
    expect((await ctx.models.OwnerHold.findById(h.id).lean()).status).toBe('converted');
  });

  it('OD17-05 an expired hold waives nothing: within the notice the booking is refused as too soon', async () => {
    const { hold: h } = await http.ok(hold('STY', '2026-11-02T13:00'));
    clock.set(plus(20));
    expectError(await http.ownerBook('RET', 'STY', '2026-11-02T13:00', { holdId: h.id }), 422, 'INSUFFICIENT_NOTICE');
  });

  it('HLD-04 with no sweep: once the hold expires a customer books it (201) and conversion → 409 HOLD_NOT_ACTIVE; hold expired', async () => {
    const { hold: h } = await http.ok(hold('STY', '2026-11-04T10:00'));
    clock.set(plus(20)); // exactly expiresAt
    await http.ok(http.customerBook('RET', 'STY', '2026-11-04T10:00'));
    expectError(await http.ownerBook('RET2', 'STY', '2026-11-04T10:00', { holdId: h.id }), 409, 'HOLD_NOT_ACTIVE');
    expect((await ctx.models.OwnerHold.findById(h.id).lean()).status).toBe('expired');
    expect(await count('SlotClaim', { holderType: 'owner_hold' })).toBe(0);
  });

  it('converting an expired hold whose slot is still free → 409 HOLD_NOT_ACTIVE (the owner rebooks without holdId)', async () => {
    const { hold: h } = await http.ok(hold('STY', '2026-11-04T10:00'));
    clock.set(plus(21));
    expectError(await http.ownerBook('RET', 'STY', '2026-11-04T10:00', { holdId: h.id }), 409, 'HOLD_NOT_ACTIVE');
    expect(await count('Appointment')).toBe(0);
    await http.ok(http.ownerBook('RET', 'STY', '2026-11-04T10:00'));
  });

  it('an owner reschedule onto an expired hold succeeds (expired holds are cleared first)', async () => {
    const appt = await http.ok(http.customerBook('RET', 'STY', '2026-11-04T14:00'));
    await http.ok(hold('STY', '2026-11-04T10:00'));
    clock.set(plus(20));
    await http.ok(http.reschedule(appt.id, '2026-11-04T10:00'), 200);
  });

  it('HLD-06 release frees the slot; a new hold can be extended once (+20 min), a second extend → 409', async () => {
    const { hold: first } = await http.ok(hold('STY', '2026-11-04T10:00'));
    const released = await http.ok(release(first.id), 200);
    expect(released.hold.status).toBe('released');
    expect(await count('SlotClaim')).toBe(0);
    expectError(await release(first.id), 409, 'HOLD_NOT_ACTIVE');

    const { hold: second } = await http.ok(hold('STY', '2026-11-04T10:00'));
    clock.set(plus(10));
    const extended = await http.ok(extend(second.id), 200);
    expect(extended.hold).toMatchObject({ expiresAt: plus(40), extendedOnce: true });
    expect((await claimsOf(second.id)).every((c) => c.expiresAt.toISOString() === plus(40))).toBe(true);
    expectError(await extend(second.id), 409, 'HOLD_NOT_ACTIVE');
  });

  it('extending an expired or released hold → 409 HOLD_NOT_ACTIVE; an unknown hold → 404', async () => {
    const { hold: h } = await http.ok(hold('STY', '2026-11-04T10:00'));
    clock.set(plus(20));
    expectError(await extend(h.id), 409, 'HOLD_NOT_ACTIVE');
    expectError(await extend(new mongoose.Types.ObjectId().toString()), 404, 'NOT_FOUND');
    expectError(await release(new mongoose.Types.ObjectId().toString()), 404, 'NOT_FOUND');
  });

  it('GET /admin/holds?active=true lists only holds that are active and not yet expired', async () => {
    const { hold: a } = await http.ok(hold('STY', '2026-11-04T10:00'));
    clock.set(plus(10));
    const { hold: b } = await http.ok(hold('STY', '2026-11-04T14:00'));
    const { hold: c } = await http.ok(hold('STY', '2026-11-05T10:00'));
    await http.ok(release(c.id), 200);
    clock.set(plus(25)); // a expired at +20, b expires at +30

    const res = await http.ok(activeHolds(), 200);
    expect(res).toEqual({ data: [expect.objectContaining({ id: b.id, status: 'active' })], nextCursor: null });
    expect(res.data.map((x) => x.id)).not.toContain(a.id);
  });

  it('HLD-07 a returning customer → 403 on every hold route', async () => {
    const id = new mongoose.Types.ObjectId().toString();
    const user = clerkIdOf('RET');
    expect((await hold('STY', '2026-11-04T10:00', {}, user)).status).toBe(403);
    expect((await request(app).get('/api/v1/admin/holds?active=true').set('x-test-user', user)).status).toBe(403);
    expect((await request(app).post(`/api/v1/admin/holds/${id}/extend`).set('x-test-user', user).send({})).status).toBe(403);
    expect((await request(app).post(`/api/v1/admin/holds/${id}/release`).set('x-test-user', user).send({})).status).toBe(403);
  });

  it('sweepExpiredHolds expires overdue holds and removes their claims; live holds are untouched', async () => {
    const mk = async (expiresAt, offsetMin) => {
      const startAt = new Date(T0.getTime() + (24 * 60 + offsetMin) * MINUTE);
      const doc = await ctx.models.OwnerHold.create({ startAt, blockEndAt: new Date(startAt.getTime() + 30 * MINUTE), serviceId: fx.services.STY._id, status: 'active', expiresAt, createdByClerkUserId: OWNER });
      await ctx.models.SlotClaim.insertMany(
        [0, 15].map((m) => ({ resourceId: 'teion', slotStart: new Date(startAt.getTime() + m * MINUTE), holderType: 'owner_hold', holderId: doc._id, expiresAt })),
      );
      return doc;
    };
    const old = await mk(new Date(T0.getTime() - 1), 0);
    const live = await mk(new Date(T0.getTime() + 10 * MINUTE), 120);
    expect(await booking.sweepExpiredHolds()).toEqual({ expired: 1 });
    expect((await ctx.models.OwnerHold.findById(old._id).lean()).status).toBe('expired');
    expect(await count('SlotClaim', { holderId: old._id })).toBe(0);
    expect((await ctx.models.OwnerHold.findById(live._id).lean()).status).toBe('active');
    expect(await count('SlotClaim', { holderId: live._id })).toBe(2);
    expect(await booking.sweepExpiredHolds()).toEqual({ expired: 0 });
  });
});

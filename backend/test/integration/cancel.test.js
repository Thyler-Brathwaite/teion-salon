import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp, OWNER } from '../support/buildApp.js';
import { startDb } from '../support/db.js';
import { seedFixtures, clerkIdOf } from '../support/seed.js';
import { T0, HOUR, MINUTE, tt } from '../support/fixtures.js';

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

const after = (ms) => clock.set(T0.getTime() + ms);
const key = () => randomUUID();

async function customerBook(name, service, localStart) {
  const res = await request(app)
    .post('/api/v1/me/appointments')
    .set('x-test-user', clerkIdOf(name))
    .set('Idempotency-Key', key())
    .send({ serviceId: String(fx.services[service]._id), startAt: tt(localStart).toISOString() });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body;
}

async function ownerBook(name, service, localStart, overrides = []) {
  const res = await request(app)
    .post('/api/v1/admin/appointments')
    .set('x-test-user', OWNER)
    .set('Idempotency-Key', key())
    .send({ clientId: String(fx.clients[name]._id), serviceId: String(fx.services[service]._id), startAt: tt(localStart).toISOString(), notifyClient: true, overrides });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body;
}

const customerCancel = (name, id, body = {}) =>
  request(app).post(`/api/v1/me/appointments/${id}/cancel`).set('x-test-user', clerkIdOf(name)).set('Idempotency-Key', key()).send(body);
const ownerCancel = (id, body = { reason: 'Client phoned', notifyClient: true }) =>
  request(app).post(`/api/v1/admin/appointments/${id}/cancel`).set('x-test-user', OWNER).set('Idempotency-Key', key()).send(body);
const detail = (name, id) => request(app).get(`/api/v1/me/appointments/${id}`).set('x-test-user', clerkIdOf(name));

const expectError = (res, status, code) => {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  expect(res.body.error.code).toBe(code);
};
const statusOf = async (id) => (await ctx.models.Appointment.findById(id).lean()).status;
const claimsOf = (id) => ctx.models.SlotClaim.countDocuments({ holderId: id });

describe('cancellation (CAN)', () => {
  it('CAN-01/09 a customer cancels inside the window: cancelled, claims released, slot free again, 2 outbox rows, audited', async () => {
    const appt = await customerBook('RET', 'STY', '2026-11-20T10:00');
    after(10 * HOUR);
    const res = await customerCancel('RET', appt.id, { reason: 'Change of plans' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ status: 'cancelled', canCancel: false, cancellation: { by: 'client' } });
    expect(await statusOf(appt.id)).toBe('cancelled');
    expect(await claimsOf(appt.id)).toBe(0);

    const rows = await ctx.models.Outbox.find({ eventType: 'appointment.cancelled' }).lean();
    expect(rows.map((r) => r.recipient.kind).sort()).toEqual(['client', 'owner']);
    expect(await ctx.models.AuditLog.countDocuments({ action: 'appointment.cancel', entityId: appt.id })).toBe(1);

    // The freed slot can be booked again, and cancelling created no new appointment
    expect(await ctx.models.Appointment.countDocuments()).toBe(1);
    await customerBook('RET2', 'STY', '2026-11-20T10:00');
  });

  it('CAN-02 more than 48 h after booking → 422 CANCELLATION_WINDOW_CLOSED (after_booking_window) with the salon phone', async () => {
    const appt = await customerBook('RET', 'STY', '2026-11-20T10:00');
    after(49 * HOUR);
    const res = await customerCancel('RET', appt.id);
    expectError(res, 422, 'CANCELLATION_WINDOW_CLOSED');
    expect(res.body.error.details).toEqual({ reason: 'after_booking_window', phone: '(868) 752-3174' });
    expect(await statusOf(appt.id)).toBe('confirmed');
    expect(await claimsOf(appt.id)).toBe(5);
  });

  it('CAN-03 the detail view reports canCancel and cancellableUntil as the policy says', async () => {
    const appt = await customerBook('RET', 'STY', '2026-11-20T10:00');
    after(1 * HOUR);
    expect((await detail('RET', appt.id)).body).toMatchObject({ canCancel: true, cancellableUntil: '2026-11-04T12:00:00.000Z' });
    after(48 * HOUR);
    expect((await detail('RET', appt.id)).body).toMatchObject({ canCancel: false, cancellableUntil: null });
  });

  it('CAN-04 the 48 h after booking is exclusive: at +48 h → 422, at +48 h − 1 ms → 200', async () => {
    const appt = await customerBook('RET', 'STY', '2026-11-20T10:00');
    after(48 * HOUR);
    expectError(await customerCancel('RET', appt.id), 422, 'CANCELLATION_WINDOW_CLOSED');
    after(48 * HOUR - 1);
    expect((await customerCancel('RET', appt.id)).status).toBe(200);
  });

  it('CAN-04b an appointment 47 h away → 422 (too_close_to_appointment)', async () => {
    // Wed 07:00 is outside hours, so the owner books it with an override
    const appt = await ownerBook('RET', 'Z60', '2026-11-04T07:00', [{ rule: 'OUTSIDE_OPENING_HOURS', reason: 'Early start' }]);
    after(1 * HOUR);
    const res = await customerCancel('RET', appt.id);
    expectError(res, 422, 'CANCELLATION_WINDOW_CLOSED');
    expect(res.body.error.details.reason).toBe('too_close_to_appointment');
  });

  it('CAN-04d booked 26 h ahead: never cancellable online; the owner can still cancel', async () => {
    const bookedAt = tt('2026-11-04T08:00').getTime(); // Wed 08:00
    clock.set(bookedAt);
    const appt = await customerBook('RET', 'STY', '2026-11-05T10:00'); // Thu 10:00, 26 h later
    for (const ms of [1 * MINUTE, 20 * HOUR]) {
      clock.set(bookedAt + ms);
      const res = await customerCancel('RET', appt.id);
      expectError(res, 422, 'CANCELLATION_WINDOW_CLOSED');
      expect(res.body.error.details.reason).toBe('too_close_to_appointment');
    }
    expect((await ownerCancel(appt.id)).status).toBe(200);
  });

  it('CAN-04e when startAt − 48 h comes first: at that instant → 422, 1 ms before → 200', async () => {
    const appt = await customerBook('RET', 'STY', '2026-11-05T10:00'); // T0 + 74 h, so the limit is T0 + 26 h
    after(26 * HOUR);
    expectError(await customerCancel('RET', appt.id), 422, 'CANCELLATION_WINDOW_CLOSED');
    after(26 * HOUR - 1);
    expect((await customerCancel('RET', appt.id)).status).toBe(200);
  });

  it('CAN-04f a booking whose window is closed at creation says canCancel: false', async () => {
    clock.set(tt('2026-11-04T08:00')); // Wed 08:00; Thu 10:00 is 26 h away
    const appt = await customerBook('RET', 'STY', '2026-11-05T10:00');
    expect(appt).toMatchObject({ canCancel: false, cancellableUntil: null });
  });

  it('CAN-05 cancelling a cancelled or completed appointment → 409 INVALID_STATE_TRANSITION', async () => {
    const appt = await customerBook('RET', 'STY', '2026-11-20T10:00');
    expect((await ownerCancel(appt.id)).status).toBe(200);
    expectError(await ownerCancel(appt.id), 409, 'INVALID_STATE_TRANSITION');
    expectError(await customerCancel('RET', appt.id), 409, 'INVALID_STATE_TRANSITION');

    const other = await customerBook('RET', 'STY', '2026-11-21T10:00');
    await ctx.models.Appointment.updateOne({ _id: other.id }, { status: 'completed' });
    expectError(await ownerCancel(other.id), 409, 'INVALID_STATE_TRANSITION');
  });

  it("CAN-06 / AUTH-08 another client's appointment → 404 for read and cancel; it stays unchanged", async () => {
    const theirs = await customerBook('RET2', 'STY', '2026-11-20T10:00');
    expectError(await detail('RET', theirs.id), 404, 'NOT_FOUND');
    expectError(await customerCancel('RET', theirs.id), 404, 'NOT_FOUND');
    expect(await statusOf(theirs.id)).toBe('confirmed');
    expect(await claimsOf(theirs.id)).toBe(5);
  });

  it('CAN-07 outside the customer window the owner cancels with a reason; notifyClient false → owner row only; audited', async () => {
    const appt = await customerBook('RET', 'STY', '2026-11-20T10:00');
    after(49 * HOUR);
    const res = await ownerCancel(appt.id, { reason: 'Client phoned to cancel', notifyClient: false });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ status: 'cancelled', cancellation: { by: 'owner' } });
    const rows = await ctx.models.Outbox.find({ eventType: 'appointment.cancelled' }).lean();
    expect(rows.map((r) => r.recipient.kind)).toEqual(['owner']);
    const audit = await ctx.models.AuditLog.findOne({ action: 'appointment.cancel' }).lean();
    expect(audit.actor).toEqual({ type: 'owner', clerkUserId: OWNER });
    expect((await ctx.models.Appointment.findById(appt.id).lean()).cancellation).toMatchObject({ byActorType: 'owner', reason: 'Client phoned to cancel', late: true });
  });

  it.each([
    ['no reason', { notifyClient: true }],
    ['a blank reason', { reason: '   ', notifyClient: true }],
    ['no notifyClient', { reason: 'x' }],
  ])('CAN-07b owner cancel with %s → 400', async (_label, body) => {
    const appt = await customerBook('RET', 'STY', '2026-11-20T10:00');
    expectError(await ownerCancel(appt.id, body), 400, 'VALIDATION_FAILED');
    expect(await statusOf(appt.id)).toBe('confirmed');
  });

  it('CAN-08 after the start has passed, the customer cannot cancel online', async () => {
    const appt = await customerBook('RET', 'STY', '2026-11-04T10:00');
    clock.set(tt('2026-11-04T10:30'));
    expectError(await customerCancel('RET', appt.id), 422, 'CANCELLATION_WINDOW_CLOSED');
  });

  it('BKG-10 (cancel part) after the owner cancels one of 3 upcoming, a new booking succeeds', async () => {
    const booked = [];
    for (const day of ['20', '21', '23']) booked.push(await customerBook('RET', 'STY', `2026-11-${day}T10:00`));
    const blocked = await request(app)
      .post('/api/v1/me/appointments')
      .set('x-test-user', 'user_ret')
      .set('Idempotency-Key', key())
      .send({ serviceId: String(fx.services.STY._id), startAt: tt('2026-11-25T10:00').toISOString() });
    expectError(blocked, 409, 'LIMIT_REACHED');
    expect((await ownerCancel(booked[0].id)).status).toBe(200);
    await customerBook('RET', 'STY', '2026-11-25T10:00');
  });

  it('cancelling needs an Idempotency-Key', async () => {
    const appt = await customerBook('RET', 'STY', '2026-11-20T10:00');
    const res = await request(app).post(`/api/v1/me/appointments/${appt.id}/cancel`).set('x-test-user', 'user_ret').send({});
    expectError(res, 400, 'VALIDATION_FAILED');
  });
});

// Follow-up C (BE-C): each booking keeps the cancelling policy it was booked under
describe('cancel policy snapshot (CAN-11, CAN-12)', () => {
  async function setPolicy(hours) {
    const current = await request(app).get('/api/v1/admin/settings/booking').set('x-test-user', OWNER);
    const { timezone: _tz, slotGranularityMinutes: _g, version, ...rest } = current.body;
    const res = await request(app)
      .put('/api/v1/admin/settings/booking')
      .set('x-test-user', OWNER)
      .send({ ...rest, cancellationPolicy: { afterBookingHours: hours, beforeAppointmentHours: hours, lateBehavior: 'block' }, version });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  }

  it('CAN-11 a later policy change leaves a booked appointment on the policy it was booked under', async () => {
    const appt = await customerBook('RET', 'STY', '2026-11-09T10:00');
    expect((await ctx.models.Appointment.findById(appt.id).lean()).cancellationPolicy).toEqual({ afterBookingHours: 48, beforeAppointmentHours: 48 });
    await setPolicy(24);
    expect((await detail('RET', appt.id)).body.cancellableUntil).toBe(new Date(T0.getTime() + 48 * HOUR).toISOString());
    after(30 * HOUR);
    expect((await customerCancel('RET', appt.id)).status).toBe(200);
  });

  it('CAN-11 an owner booking keeps the policy too', async () => {
    const appt = await ownerBook('RET', 'STY', '2026-11-09T10:00');
    expect((await ctx.models.Appointment.findById(appt.id).lean()).cancellationPolicy).toEqual({ afterBookingHours: 48, beforeAppointmentHours: 48 });
  });

  it('CAN-11 an appointment from before the snapshot follows the current setting', async () => {
    const appt = await customerBook('RET', 'STY', '2026-11-09T10:00');
    await ctx.models.Appointment.collection.updateOne({ _id: ctx.models.Appointment.castObject({ _id: appt.id })._id }, { $unset: { cancellationPolicy: '' } });
    await setPolicy(24);
    after(30 * HOUR);
    expectError(await customerCancel('RET', appt.id), 422, 'CANCELLATION_WINDOW_CLOSED');
  });

  it('CAN-12 a reschedule recomputes the deadline from the new start with the booked policy', async () => {
    const appt = await customerBook('RET', 'STY', '2026-11-09T10:00');
    await setPolicy(72);
    const moved = await request(app)
      .post(`/api/v1/admin/appointments/${appt.id}/reschedule`)
      .set('x-test-user', OWNER)
      .set('Idempotency-Key', key())
      .send({ startAt: tt('2026-11-05T10:00').toISOString(), notifyClient: false });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    expect((await detail('RET', appt.id)).body.cancellableUntil).toBe(tt('2026-11-03T10:00').toISOString());
  });
});

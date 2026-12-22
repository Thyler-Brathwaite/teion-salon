import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import mongoose from 'mongoose';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp } from '../support/buildApp.js';
import { startDb } from '../support/db.js';
import { seedFixtures, clerkIdOf } from '../support/seed.js';
import { createRecorderMailer } from '../support/recorderMailer.js';
import { HRS_BRK, tt } from '../support/fixtures.js';

let ctx;
let fx; // seeded services and clients
let app;
let clock;
let writes;

beforeAll(async () => {
  ctx = await startDb();
});
afterAll(async () => {
  await ctx?.stop();
});
afterEach(async () => {
  await ctx.connection.db.admin().command({ configureFailPoint: 'failCommand', mode: 'off' });
});

async function setup({ now = '2026-11-02T12:00:00Z', hours } = {}) {
  await ctx.reset();
  fx = await seedFixtures(ctx.models, hours ? { hours } : {});
  clock = createFixedClock(now);
  writes = 0;
  ({ app } = await buildBookingApp(ctx, { clock, onWrite: () => (writes += 1) }));
}
beforeEach(() => setup());

const book = (service, localStart, { as = 'RET', key = randomUUID(), extra = {} } = {}) =>
  request(app)
    .post('/api/v1/me/appointments')
    .set('x-test-user', as.startsWith('user_') ? as : clerkIdOf(as))
    .set('Idempotency-Key', key)
    .send({ serviceId: String(fx.services[service]._id), startAt: tt(localStart).toISOString(), ...extra });

const count = (model, filter = {}) => ctx.models[model].countDocuments(filter);
const expectError = (res, status, code) => {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  expect(res.body.error.code).toBe(code);
};

describe('customer booking (BKG)', () => {
  it('BKG-01 books STY on Wed 10:00: snapshot, block, 5 claims, 2 outbox rows, 1 audit row, completed key', async () => {
    const key = randomUUID();
    const res = await book('STY', '2026-11-04T10:00', { key });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({
      status: 'confirmed',
      service: { name: 'Service STY', durationMinutes: 60, priceCents: 10_000, currency: 'TTD' },
      startAt: '2026-11-04T14:00:00.000Z',
      endAt: '2026-11-04T15:00:00.000Z',
      salonDate: '2026-11-04',
      localTime: '10:00',
      timezone: 'America/Port_of_Spain',
      canCancel: true,
      cancellableUntil: '2026-11-02T14:00:00.000Z', // startAt − 48 h comes before createdAt + 48 h
      cancellation: null,
    });

    const appt = await ctx.models.Appointment.findById(res.body.id).lean();
    expect(appt.service).toMatchObject({ name: 'Service STY', durationMinutes: 60, bufferAfterMinutes: 15, priceCents: 10_000, serviceVersion: 1 });
    expect(appt.blockEndAt.toISOString()).toBe('2026-11-04T15:15:00.000Z');
    expect(appt).toMatchObject({ status: 'confirmed', source: 'customer', clientId: fx.clients.RET._id, createdBy: { actorType: 'client', clerkUserId: 'user_ret' } });
    expect(appt.createdAt.toISOString()).toBe('2026-11-02T12:00:00.000Z'); // from the injected clock

    const claims = await ctx.models.SlotClaim.find({ holderId: appt._id }).sort({ slotStart: 1 }).lean();
    expect(claims.map((c) => c.slotStart.toISOString().slice(11, 16))).toEqual(['14:00', '14:15', '14:30', '14:45', '15:00']);
    expect(claims.every((c) => c.holderType === 'appointment' && c.resourceId === 'teion')).toBe(true);

    const outbox = await ctx.models.Outbox.find().sort({ dedupeKey: 1 }).lean();
    expect(outbox.map((o) => [o.dedupeKey, o.recipient.email, o.status])).toEqual([
      [`appointment.created:${appt._id}:v0:client`, 'ret@example.com', 'pending'],
      [`appointment.created:${appt._id}:v0:owner`, 'owner@example.com', 'pending'],
    ]);
    expect(await ctx.models.AuditLog.find({ action: 'appointment.create', entityId: appt._id }).countDocuments()).toBe(1);
    expect(await ctx.models.IdempotencyKey.findOne({ key }).lean()).toMatchObject({ state: 'completed', responseStatus: 201 });
    expect(writes).toBe(1);
  });

  it('BKG-03 notice boundary is inclusive: 12 h before is fine, 11.5 h is not', async () => {
    await setup({ now: tt('2026-11-03T22:00').toISOString() });
    expectError(await book('STY', '2026-11-04T09:30'), 422, 'INSUFFICIENT_NOTICE');
    expect((await book('STY', '2026-11-04T10:00')).status).toBe(201);
  });

  it('BKG-04 horizon: the last day 3 months ahead is bookable, the next day is not', async () => {
    await setup({ now: tt('2026-11-04T08:00').toISOString() });
    expect((await book('STY', '2027-02-04T15:30')).status).toBe(201);
    expectError(await book('STY', '2027-02-05T10:00'), 422, 'OUTSIDE_BOOKING_HORIZON');
  });

  it('BKG-05 customers must use the 30-minute increment', async () => {
    expectError(await book('STY', '2026-11-04T10:10'), 422, 'SLOT_MISALIGNED');
    expectError(await book('STY', '2026-11-04T10:15'), 422, 'SLOT_MISALIGNED');
  });

  it('BKG-06 past closing, across the break, or on a closed day → 422 OUTSIDE_OPENING_HOURS', async () => {
    await setup({ hours: HRS_BRK });
    expectError(await book('WIG', '2026-11-04T15:00'), 422, 'OUTSIDE_OPENING_HOURS');
    expectError(await book('STY', '2026-11-04T11:30'), 422, 'OUTSIDE_OPENING_HOURS');
    expectError(await book('STY', '2026-11-10T10:00'), 422, 'OUTSIDE_OPENING_HOURS');
    expect(await count('Appointment')).toBe(0);
  });

  it('BKG-07 an archived or unknown service → 422 SERVICE_UNAVAILABLE', async () => {
    expectError(await book('ARC', '2026-11-04T10:00'), 422, 'SERVICE_UNAVAILABLE');
    const unknown = await request(app)
      .post('/api/v1/me/appointments')
      .set('x-test-user', 'user_ret')
      .set('Idempotency-Key', randomUUID())
      .send({ serviceId: String(new mongoose.Types.ObjectId()), startAt: tt('2026-11-04T10:00').toISOString() });
    expectError(unknown, 422, 'SERVICE_UNAVAILABLE');
  });

  it('BKG-08 anything overlapping an existing booking → 409 SLOT_UNAVAILABLE; still one appointment', async () => {
    expect((await book('Z60', '2026-11-04T10:00', { as: 'RET2' })).status).toBe(201);
    for (const [service, start] of [['Z60', '09:30'], ['Z60', '10:00'], ['Z60', '10:30'], ['WIG', '09:00']]) {
      expectError(await book(service, `2026-11-04T${start}`), 409, 'SLOT_UNAVAILABLE');
    }
    expect(await count('Appointment')).toBe(1);
    expect(await count('SlotClaim')).toBe(4);
  });

  it('BKG-09 touching bookings do not conflict (half-open, zero buffer)', async () => {
    expect((await book('Z60', '2026-11-04T10:00', { as: 'RET2' })).status).toBe(201);
    expect((await book('Z60', '2026-11-04T09:00')).status).toBe(201);
    expect((await book('Z60', '2026-11-04T11:00')).status).toBe(201);
  });

  it('BKG-10 a 4th upcoming booking → 409 LIMIT_REACHED (max_upcoming); once one has started, booking works again', async () => {
    for (const day of ['04', '05', '06']) expect((await book('STY', `2026-11-${day}T10:00`)).status).toBe(201);
    const fourth = await book('STY', '2026-11-07T10:00');
    expectError(fourth, 409, 'LIMIT_REACHED');
    expect(fourth.body.error.details).toEqual({ limit: 'max_upcoming' });

    clock.set(tt('2026-11-04T10:00').getTime() + 1); // Wed's appointment has started
    expect((await book('STY', '2026-11-07T10:00')).status).toBe(201);
  });

  it.each([
    ['durationMinutes', { durationMinutes: 15 }],
    ['price', { price: 0 }],
    ['status', { status: 'completed' }],
  ])('BKG-14 a body that tries to set %s → 400, nothing stored', async (_label, extra) => {
    const res = await book('STY', '2026-11-04T10:00', { extra });
    expectError(res, 400, 'VALIDATION_FAILED');
    expect(await count('Appointment')).toBe(0);
  });

  it('BKG-15 later service edits do not change the booked snapshot', async () => {
    const created = await book('STY', '2026-11-04T10:00');
    await ctx.models.Service.updateOne({ _id: fx.services.STY._id }, { name: 'Renamed', priceCents: 1, durationMinutes: 90, $inc: { version: 1 } });
    const res = await request(app).get(`/api/v1/me/appointments/${created.body.id}`).set('x-test-user', 'user_ret');
    expect(res.status).toBe(200);
    expect(res.body.service).toMatchObject({ name: 'Service STY', durationMinutes: 60, priceCents: 10_000 });
    expect(res.body.endAt).toBe('2026-11-04T15:00:00.000Z');
  });

  it('BKG-16 (B3 part) the booking is saved with pending outbox rows; nothing waits on a mailer', async () => {
    expect((await book('STY', '2026-11-04T10:00')).status).toBe(201);
    expect(await count('Outbox', { status: 'pending' })).toBe(2);
  });

  it('BKG-16 (B5 part) a mailer that fails every call changes nothing about the 201; the rows stay pending after one attempt', async () => {
    const plain = await book('STY', '2026-11-04T10:00');
    await setup();
    const mailer = createRecorderMailer();
    mailer.failNext('transient', 500, 2);
    const built = await buildBookingApp(ctx, { clock, mailer });
    app = built.app;
    const res = await book('STY', '2026-11-04T10:00');
    expect(res.status).toBe(201);
    expect(Object.keys(res.body).sort()).toEqual(Object.keys(plain.body).sort());
    expect(res.body.startAt).toBe(plain.body.startAt);
    expect(res.body.status).toBe(plain.body.status);
    await built.sender.idle();
    const rows = await ctx.models.Outbox.find({}).lean();
    expect(rows).toHaveLength(2);
    for (const r of rows) {
      expect(r.status).toBe('pending');
      expect(r.attempts).toBe(1);
    }
  });

  it('AUTH-09 a clientId in the body → 400; identity always comes from the token', async () => {
    const res = await book('STY', '2026-11-04T10:00', { extra: { clientId: String(fx.clients.RET2._id) } });
    expectError(res, 400, 'VALIDATION_FAILED');
    expect(await count('Appointment')).toBe(0);
  });

  it('AUTH-13 a signed-in user with no client record → 403 CLIENT_NOT_APPROVED (status null)', async () => {
    const res = await book('STY', '2026-11-04T10:00', { as: 'user_none' });
    expectError(res, 403, 'CLIENT_NOT_APPROVED');
    expect(res.body.error.details).toEqual({ status: null });
  });

  it.each([
    ['PEN', 'pending'],
    ['REJ', 'rejected'],
    ['SUS', 'suspended'],
  ])('CLI-04 %s client → 403 CLIENT_NOT_APPROVED with status %s', async (name, status) => {
    const res = await book('STY', '2026-11-04T10:00', { as: name });
    expectError(res, 403, 'CLIENT_NOT_APPROVED');
    expect(res.body.error.details).toEqual({ status });
  });

  it('a retried transaction body still writes one appointment, one audit row, two outbox rows, one cache invalidation', async () => {
    // Armed once, right before the claim insert, so the transient error hits
    // mid-transaction (after the appointment insert), not the idempotency record.
    let armed = false;
    const hooks = {
      beforeClaimInsert: async () => {
        if (armed) return;
        armed = true;
        await ctx.connection.db.admin().command({
          configureFailPoint: 'failCommand',
          mode: { times: 1 },
          data: { failCommands: ['insert'], errorCode: 112, errorLabels: ['TransientTransactionError'] },
        });
      },
    };
    ({ app } = await buildBookingApp(ctx, { clock, hooks, onWrite: () => (writes += 1) }));
    expect((await book('STY', '2026-11-04T10:00')).status).toBe(201);
    expect(await count('Appointment')).toBe(1);
    expect(await count('AuditLog')).toBe(1);
    expect(await count('Outbox')).toBe(2);
    expect(await count('SlotClaim')).toBe(5);
    expect(writes).toBe(1);
  });

  it("a customer cannot read another client's appointment (404, not 403)", async () => {
    const theirs = await book('STY', '2026-11-04T10:00', { as: 'RET2' });
    const res = await request(app).get(`/api/v1/me/appointments/${theirs.body.id}`).set('x-test-user', 'user_ret');
    expectError(res, 404, 'NOT_FOUND');
  });
});

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import mongoose from 'mongoose';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp, OWNER } from '../support/buildApp.js';
import { startDb } from '../support/db.js';
import { seedFixtures, clerkIdOf } from '../support/seed.js';
import { tt } from '../support/fixtures.js';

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

async function setup(now = '2026-11-02T12:00:00Z') {
  await ctx.reset();
  fx = await seedFixtures(ctx.models);
  clock = createFixedClock(now);
  ({ app } = await buildBookingApp(ctx, { clock }));
}
beforeEach(() => setup());

const ownerBook = (client, service, localStart, body = {}) =>
  request(app)
    .post('/api/v1/admin/appointments')
    .set('x-test-user', OWNER)
    .set('Idempotency-Key', randomUUID())
    .send({
      clientId: typeof client === 'string' ? String(fx.clients[client]._id) : String(client),
      serviceId: String(fx.services[service]._id),
      startAt: tt(localStart).toISOString(),
      notifyClient: true,
      ...body,
    });

const customerBook = (name, service, localStart) =>
  request(app)
    .post('/api/v1/me/appointments')
    .set('x-test-user', clerkIdOf(name))
    .set('Idempotency-Key', randomUUID())
    .send({ serviceId: String(fx.services[service]._id), startAt: tt(localStart).toISOString() });

const override = (rule, reason = 'Teion agreed by phone') => ({ rule, reason });
const expectError = (res, status, code) => {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  expect(res.body.error.code).toBe(code);
};
const count = (model, filter = {}) => ctx.models[model].countDocuments(filter);
const at = (local, ms = 0) => new Date(tt(local).getTime() + ms).toISOString();

describe('owner booking (BKG, SBY-09)', () => {
  it('BKG-02 a start already passed by 1 ms → 422 SLOT_IN_PAST, even with the notice override', async () => {
    await setup(at('2026-11-04T10:00', 1));
    expectError(await ownerBook('RET', 'STY', '2026-11-04T10:00', { overrides: [override('INSUFFICIENT_NOTICE')] }), 422, 'SLOT_IN_PAST');
  });

  it('BKG-02b a start exactly now → 422 SLOT_IN_PAST (startAt > now is required)', async () => {
    await setup(at('2026-11-04T10:00'));
    expectError(await ownerBook('RET', 'STY', '2026-11-04T10:00', { overrides: [override('INSUFFICIENT_NOTICE')] }), 422, 'SLOT_IN_PAST');
  });

  it('BKG-02c a start 1 ms ahead with the notice override → 201', async () => {
    await setup(at('2026-11-04T10:00', -1));
    expect((await ownerBook('RET', 'STY', '2026-11-04T10:00', { overrides: [override('INSUFFICIENT_NOTICE')] })).status).toBe(201);
  });

  it.each(['SLOT_IN_PAST', 'SLOT_UNAVAILABLE', 'SERVICE_UNAVAILABLE', 'CLIENT_NOT_APPROVED'])('BKG-02d an override of %s → 400', async (rule) => {
    expectError(await ownerBook('RET', 'STY', '2026-11-04T10:00', { overrides: [override(rule)] }), 400, 'VALIDATION_FAILED');
    expect(await count('Appointment')).toBe(0);
  });

  it('BKG-05 the owner may book any 15-minute boundary', async () => {
    expect((await ownerBook('RET', 'STY', '2026-11-04T10:15')).status).toBe(201);
    expectError(await ownerBook('RET2', 'STY', '2026-11-05T10:10'), 422, 'SLOT_MISALIGNED');
  });

  it('BKG-09b the buffer is part of the block: Z60 at 11:00 clashes with STY at 10:00, 11:15 does not', async () => {
    expect((await customerBook('RET2', 'STY', '2026-11-04T10:00')).status).toBe(201);
    expectError(await ownerBook('RET', 'Z60', '2026-11-04T11:00'), 409, 'SLOT_UNAVAILABLE');
    expect((await ownerBook('RET', 'Z60', '2026-11-04T11:15')).status).toBe(201);
  });

  it('BKG-17 owner policy overrides: none → 422; with a reason → 201 and audited; never past an overlap → 409', async () => {
    await setup(at('2026-11-04T08:00'));
    expectError(await ownerBook('RET', 'STY', '2026-11-04T10:00'), 422, 'INSUFFICIENT_NOTICE');

    const overrides = [override('INSUFFICIENT_NOTICE', 'Client called, Teion agreed')];
    const res = await ownerBook('RET', 'STY', '2026-11-04T10:00', { overrides });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.policyOverrides).toEqual(overrides);
    const audit = await ctx.models.AuditLog.findOne({ action: 'appointment.create' }).lean();
    expect(audit.actor).toEqual({ type: 'owner', clerkUserId: OWNER });
    expect(audit.changes.policyOverrides).toEqual(overrides);

    const every = ['NEW_CLIENT_WINDOW_CLOSED', 'INSUFFICIENT_NOTICE', 'OUTSIDE_BOOKING_HORIZON', 'OUTSIDE_OPENING_HOURS', 'LIMIT_REACHED'].map((r) => override(r));
    expectError(await ownerBook('RET2', 'STY', '2026-11-04T10:30', { overrides: every }), 409, 'SLOT_UNAVAILABLE');
    expect(await count('Appointment')).toBe(1);
  });

  it('BKG-18 a walk-in with no email: only the owner outbox row', async () => {
    const res = await ownerBook('WALK', 'STY', '2026-11-04T10:00');
    expect(res.status).toBe(201);
    const rows = await ctx.models.Outbox.find().lean();
    expect(rows.map((r) => r.recipient.kind)).toEqual(['owner']);
  });

  it('notifyClient: false → no client outbox row', async () => {
    expect((await ownerBook('RET', 'STY', '2026-11-04T10:00', { notifyClient: false })).status).toBe(201);
    expect((await ctx.models.Outbox.find().lean()).map((r) => r.recipient.kind)).toEqual(['owner']);
  });

  it("BKG-19 a standby entry belonging to another client → 409 INVALID_STATE_TRANSITION; nothing stored", async () => {
    const entry = await waitingEntry('RET2');
    expectError(await ownerBook('RET', 'STY', '2026-11-20T10:00', { standbyEntryId: String(entry._id) }), 409, 'INVALID_STATE_TRANSITION');
    expect(await count('Appointment')).toBe(0);
    expect((await ctx.models.StandbyEntry.findById(entry._id).lean()).status).toBe('waiting');
  });

  it('an expired standby entry (past removeAt) cannot be booked from → 409', async () => {
    const entry = await waitingEntry('RET', { removeAt: new Date('2026-11-01T00:00:00Z') });
    expectError(await ownerBook('RET', 'STY', '2026-11-20T10:00', { standbyEntryId: String(entry._id) }), 409, 'INVALID_STATE_TRANSITION');
  });

  it('SBY-09 booking a standby candidate: source admin_from_standby, entry booked, in one transaction', async () => {
    const entry = await waitingEntry('RET');
    const res = await ownerBook('RET', 'STY', '2026-11-20T10:00', { standbyEntryId: String(entry._id) });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({ source: 'admin_from_standby', standbyEntryId: String(entry._id) });
    expect(await ctx.models.StandbyEntry.findById(entry._id).lean()).toMatchObject({ status: 'booked', appointmentId: new mongoose.Types.ObjectId(res.body.id) });
  });

  it('BKG-20 an unknown client → 404; a pending client → 403 even with every override', async () => {
    expectError(await ownerBook(new mongoose.Types.ObjectId(), 'STY', '2026-11-04T10:00'), 404, 'NOT_FOUND');
    const pending = await ownerBook('PEN', 'STY', '2026-11-04T10:00', { overrides: [override('NEW_CLIENT_WINDOW_CLOSED')] });
    expectError(pending, 403, 'CLIENT_NOT_APPROVED');
    expect(pending.body.error.details).toEqual({ status: 'pending' });
  });

  it('the admin response adds owner fields; the customer response has exactly the customer shape (HIS-07)', async () => {
    const owner = await ownerBook('RET', 'STY', '2026-11-04T10:00', { ownerNotes: 'Prefers the left chair' });
    expect(owner.body).toMatchObject({
      client: { id: String(fx.clients.RET._id), firstName: 'RET', lastName: 'Client', email: 'ret@example.com', tier: 'returning' },
      bufferAfterMinutes: 15,
      blockEndAt: '2026-11-04T15:15:00.000Z',
      source: 'admin',
      createdBy: { actorType: 'owner' },
      ownerNotes: 'Prefers the left chair',
      policyOverrides: [],
    });

    const customer = await customerBook('RET2', 'STY', '2026-11-05T10:00');
    expect(Object.keys(customer.body).sort()).toEqual(
      ['id', 'status', 'service', 'startAt', 'endAt', 'salonDate', 'localTime', 'timezone', 'canCancel', 'cancellableUntil', 'cancellation', 'createdAt', 'notes', 'hair', 'consultFor', 'services'].sort(),
    );
    expect(Object.keys(customer.body.service).sort()).toEqual(['currency', 'durationMinutes', 'group', 'id', 'kind', 'name', 'priceCents', 'priceType', 'shortestMinutes']);
  });

  it('non-owners cannot use the admin booking route (403)', async () => {
    const res = await request(app)
      .post('/api/v1/admin/appointments')
      .set('x-test-user', 'user_ret')
      .set('Idempotency-Key', randomUUID())
      .send({ clientId: String(fx.clients.RET._id), serviceId: String(fx.services.STY._id), startAt: at('2026-11-04T10:00'), notifyClient: true });
    expectError(res, 403, 'FORBIDDEN');
  });
});

async function waitingEntry(clientName, extra = {}) {
  return (
    await ctx.models.StandbyEntry.create({
      clientId: fx.clients[clientName]._id,
      serviceId: fx.services.STY._id,
      serviceName: 'Service STY',
      preferredDate: '2026-11-20',
      removeAt: new Date('2026-11-18T04:00:00Z'),
      status: 'waiting',
      addedBy: 'client',
      ...extra,
    })
  ).toObject();
}

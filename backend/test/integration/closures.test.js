import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import mongoose from 'mongoose';
import { createFixedClock } from '../../src/lib/clock.js';
import { claimKeys } from '../../src/domain/claims.js';
import { buildBookingApp, OWNER } from '../support/buildApp.js';
import { startDb } from '../support/db.js';
import { seedFixtures, clerkIdOf } from '../support/seed.js';
import { bookingHttp, expectError } from '../support/bookingHttp.js';
import { T0, MINUTE, tt } from '../support/fixtures.js';
import { renderEmail } from '../../src/domain/emailTemplates.js';

let ctx;
let fx;
let app;
let clock;
let holidays;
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
  ({ app, holidays } = await buildBookingApp(ctx, { clock }));
}
beforeEach(() => setup());

const close = (from, to, body = {}, user = OWNER) =>
  request(app)
    .post('/api/v1/admin/closures')
    .set('x-test-user', user)
    .set('Idempotency-Key', randomUUID())
    .send({ startAt: tt(from).toISOString(), endAt: tt(to).toISOString(), ...body });
const reopen = (id) => request(app).delete(`/api/v1/admin/closures/${id}`).set('x-test-user', OWNER);
const count = (model, filter = {}) => ctx.models[model].countDocuments(filter);

// An owner hold written the way Task 10's BookingService will: the hold and its
// owner_hold claims, expiring at a clock-set expiresAt.
async function seedHold(from, to, expiresAt) {
  const [hold] = await ctx.models.OwnerHold.create([
    { startAt: tt(from), blockEndAt: tt(to), serviceId: fx.services.STY._id, status: 'active', expiresAt, createdByClerkUserId: OWNER },
  ]);
  await ctx.models.SlotClaim.insertMany(
    claimKeys(tt(from), tt(to), 15).map((slotStart) => ({ resourceId: 'teion', slotStart, holderType: 'owner_hold', holderId: hold._id, expiresAt })),
  );
  return hold;
}

describe('closures (ADM-03, Review Focus 4)', () => {
  it('creates a closure with its block claims and an audit row; the private reason is returned to the owner', async () => {
    const res = await http.ok(close('2026-11-04T09:00', '2026-11-04T12:00', { publicLabel: 'Training', reason: 'Course in Port of Spain' }));
    expect(res).toMatchObject({
      startAt: '2026-11-04T13:00:00.000Z',
      endAt: '2026-11-04T16:00:00.000Z',
      publicLabel: 'Training',
      reason: 'Course in Port of Spain',
    });
    expect(await count('Closure')).toBe(1);
    expect(await count('SlotClaim', { holderType: 'block', holderId: res.id })).toBe(12);
    const audit = await ctx.models.AuditLog.findOne({ action: 'closure.create' }).lean();
    expect(audit).toMatchObject({ entityType: 'closure', actor: { type: 'owner', clerkUserId: OWNER } });
    expect(String(audit.entityId)).toBe(res.id);
  });

  it('ADM-03 a closure over a confirmed appointment → 409 CLOSURE_CONFLICTS_WITH_APPOINTMENTS listing it; no closure, no block claims', async () => {
    const appt = await http.ok(http.customerBook('RET', 'STY', '2026-11-04T10:00'));
    const res = await close('2026-11-04T09:00', '2026-11-04T12:00');
    expectError(res, 409, 'CLOSURE_CONFLICTS_WITH_APPOINTMENTS');
    expect(res.body.error.details.appointmentIds).toEqual([appt.id]);
    expect(await count('Closure')).toBe(0);
    expect(await count('SlotClaim', { holderType: 'block' })).toBe(0);
  });

  it("a closure over only an appointment's buffer also conflicts (the reservation runs to blockEndAt)", async () => {
    const appt = await http.ok(http.customerBook('RET', 'STY', '2026-11-04T10:00')); // block 10:00–11:15
    const res = await close('2026-11-04T11:00', '2026-11-04T12:00');
    expectError(res, 409, 'CLOSURE_CONFLICTS_WITH_APPOINTMENTS');
    expect(res.body.error.details.appointmentIds).toEqual([appt.id]);
  });

  it('a closure starting exactly at blockEndAt does not conflict (half-open intervals)', async () => {
    await http.ok(http.customerBook('RET', 'STY', '2026-11-04T10:00'));
    await http.ok(close('2026-11-04T11:15', '2026-11-04T12:00'));
  });

  it('cancelled appointments do not conflict', async () => {
    const appt = await http.ok(http.customerBook('RET', 'STY', '2026-11-04T10:00'));
    await http.ok(http.ownerCancel(appt.id), 200);
    await http.ok(close('2026-11-04T09:00', '2026-11-04T12:00'));
  });

  it('★ADM-03b a misaligned closure → 400', async () => {
    expectError(await close('2026-11-04T09:10', '2026-11-04T10:00'), 400, 'VALIDATION_FAILED');
    expectError(await close('2026-11-04T09:00', '2026-11-04T10:05'), 400, 'VALIDATION_FAILED');
    expect(await count('Closure')).toBe(0);
  });

  it('startAt must be before endAt, and endAt must be in the future → 400', async () => {
    expectError(await close('2026-11-04T10:00', '2026-11-04T10:00'), 400, 'VALIDATION_FAILED');
    expectError(await close('2026-11-04T11:00', '2026-11-04T10:00'), 400, 'VALIDATION_FAILED');
    expectError(await close('2026-11-01T09:00', '2026-11-02T08:00'), 400, 'VALIDATION_FAILED'); // ends exactly now
    expect(await count('Closure')).toBe(0);
  });

  it('a closure that began in the past but ends in the future is accepted', async () => {
    await http.ok(close('2026-11-02T07:00', '2026-11-02T10:00'));
  });

  it('a booking inside a closure → 409 SLOT_UNAVAILABLE; once the closure is deleted the booking succeeds', async () => {
    const closure = await http.ok(close('2026-11-04T09:00', '2026-11-04T12:00'));
    expectError(await http.customerBook('RET', 'STY', '2026-11-04T10:00'), 409, 'SLOT_UNAVAILABLE');
    expectError(await http.ownerBook('RET', 'STY', '2026-11-04T10:00'), 409, 'SLOT_UNAVAILABLE');

    const res = await reopen(closure.id);
    expect(res.status).toBe(204);
    expect(await count('Closure')).toBe(0);
    expect(await count('SlotClaim', { holderType: 'block' })).toBe(0);
    expect(await count('AuditLog', { action: 'closure.delete', entityType: 'closure' })).toBe(1);

    await http.ok(http.customerBook('RET', 'STY', '2026-11-04T10:00'));
  });

  it('two overlapping closures: the second → 409 SLOT_UNAVAILABLE', async () => {
    await http.ok(close('2026-11-04T09:00', '2026-11-04T12:00'));
    expectError(await close('2026-11-04T11:00', '2026-11-04T13:00'), 409, 'SLOT_UNAVAILABLE');
    expect(await count('Closure')).toBe(1);
  });

  it('Review Focus 4: a closure over an active owner hold → 409 SLOT_UNAVAILABLE with details.holdIds; nothing created', async () => {
    const hold = await seedHold('2026-11-04T10:00', '2026-11-04T11:15', new Date(T0.getTime() + 20 * MINUTE));
    const res = await close('2026-11-04T09:00', '2026-11-04T12:00');
    expectError(res, 409, 'SLOT_UNAVAILABLE');
    expect(res.body.error.details.holdIds).toEqual([String(hold._id)]);
    expect(await count('Closure')).toBe(0);
    expect(await count('SlotClaim', { holderType: 'owner_hold' })).toBe(5);
  });

  it('expired owner-hold claims in range are cleared and the closure succeeds', async () => {
    const hold = await seedHold('2026-11-04T10:00', '2026-11-04T11:15', T0); // expires exactly now
    const closure = await http.ok(close('2026-11-04T09:00', '2026-11-04T12:00'));
    expect(await count('SlotClaim', { holderType: 'owner_hold' })).toBe(0);
    expect(await count('SlotClaim', { holderType: 'block', holderId: closure.id })).toBe(12);
    expect((await ctx.models.OwnerHold.findById(hold._id).lean()).status).toBe('expired');
  });

  it('deleting an unknown closure → 404', async () => {
    expect((await reopen(new mongoose.Types.ObjectId().toString())).status).toBe(404);
  });

  it('customers cannot reach the closure routes (403)', async () => {
    expect((await close('2026-11-04T09:00', '2026-11-04T12:00', {}, clerkIdOf('RET'))).status).toBe(403);
  });

  it('the Idempotency-Key is required and a retry replays the 201', async () => {
    const body = { startAt: tt('2026-11-04T09:00').toISOString(), endAt: tt('2026-11-04T12:00').toISOString() };
    const missing = await request(app).post('/api/v1/admin/closures').set('x-test-user', OWNER).send(body);
    expect(missing.status).toBe(400);
    const key = randomUUID();
    const first = await request(app).post('/api/v1/admin/closures').set('x-test-user', OWNER).set('Idempotency-Key', key).send(body);
    const again = await request(app).post('/api/v1/admin/closures').set('x-test-user', OWNER).set('Idempotency-Key', key).send(body);
    expect(first.status).toBe(201);
    expect(again.status).toBe(201);
    expect(again.body.id).toBe(first.body.id);
    expect(await count('Closure')).toBe(1);
  });
});

// Follow-up D (BE-D, BE-E, BE-F): closing over bookings cancels them in the same step; standby on whole closed days goes
describe('closing over bookings (CLO-11..14)', () => {
  const WED = ['2026-11-04T00:00', '2026-11-05T00:00'];
  const book = async () => {
    const ret = await http.ok(http.customerBook('RET', 'STY', '2026-11-04T10:00'));
    const walk = await http.ok(http.ownerBook('WALK', 'STY', '2026-11-04T13:00', { notifyClient: false }));
    return [ret.id, walk.id];
  };
  const standby = (name, preferredDate) =>
    ctx.models.StandbyEntry.create({
      clientId: fx.clients[name]._id,
      serviceId: fx.services.STY._id,
      serviceName: 'Service STY',
      preferredDate,
      partOfDay: 'any',
      removeAt: new Date(tt(`${preferredDate}T00:00`).getTime() - 48 * 3_600_000),
      status: 'waiting',
      addedBy: 'client',
      note: '',
      createdAt: T0,
      updatedAt: T0,
    });

  it('CLO-11 cancels the confirmed appointments, emails the clients who have an email, then closes', async () => {
    const ids = await book();
    const res = await close(...WED, { reason: 'Family', cancelAppointments: { appointmentIds: ids, notifyClient: true } });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.cancelledAppointmentIds.sort()).toEqual([...ids].sort());
    expect(res.body.standbyRemoved).toBe(0);
    for (const id of ids) {
      const a = await ctx.models.Appointment.findById(id).lean();
      expect(a.status).toBe('cancelled');
      expect(a.cancellation).toMatchObject({ byActorType: 'owner', cause: 'closure', reason: 'Family', late: false });
      expect(await count('SlotClaim', { holderId: a._id })).toBe(0);
      expect(await count('AuditLog', { action: 'appointment.cancel', entityId: a._id })).toBe(1);
    }
    expect(await count('AuditLog', { action: 'closure.create' })).toBe(1);
    const rows = await ctx.models.Outbox.find({ eventType: 'appointment.cancelled' }).lean();
    expect(rows.filter((r) => r.recipient.kind === 'client').map((r) => r.recipient.email)).toEqual(['ret@example.com']);
    expect(rows.filter((r) => r.recipient.kind === 'owner')).toHaveLength(2);
    const a = await ctx.models.Appointment.findById(ids[0]).lean();
    const mail = renderEmail({ eventType: 'appointment.cancelled', recipientKind: 'client', appointment: a, client: fx.clients.RET, salonPhone: '(868) 752-3174', zone: 'America/Port_of_Spain' });
    expect(mail.text).toContain("Teion's Salon is closed at that time. Call (868) 752-3174 or book another time online.");
  });

  it('CLO-11 with notifyClient false only the owner rows are written; no reason gives "Salon closed"', async () => {
    const ids = await book();
    expect((await close(...WED, { cancelAppointments: { appointmentIds: ids, notifyClient: false } })).status).toBe(201);
    const rows = await ctx.models.Outbox.find({ eventType: 'appointment.cancelled' }).lean();
    expect(rows.map((r) => r.recipient.kind)).toEqual(['owner', 'owner']);
    expect((await ctx.models.Appointment.findById(ids[0]).lean()).cancellation.reason).toBe('Salon closed');
  });

  it('CLO-12 the confirmed set must match exactly: missing, extra or already cancelled ids give 409 with the current ids and change nothing', async () => {
    const ids = await book();
    const refuse = async (sent, current) => {
      const res = await close(...WED, { cancelAppointments: { appointmentIds: sent, notifyClient: true } });
      expectError(res, 409, 'CLOSURE_CONFLICTS_WITH_APPOINTMENTS');
      expect(res.body.error.details.appointmentIds.sort()).toEqual([...current].sort());
    };
    await refuse([ids[0]], ids);
    const other = await http.ok(http.customerBook('RET2', 'STY', '2026-11-05T10:00'));
    await refuse([...ids, other.id], ids);
    await http.ok(http.ownerCancel(ids[1]), 200);
    await refuse(ids, [ids[0]]);
    expect(await count('Closure')).toBe(0);
    expect(await count('Appointment', { status: 'cancelled' })).toBe(1);
    expect(await count('Outbox', { eventType: 'appointment.cancelled' })).toBe(1); // the walk-in's own cancel: owner row only
  });

  it('CLO-13 waiting standby entries on whole closed days are removed and audited; other days stay', async () => {
    const wed = await standby('RET', '2026-11-04');
    const thu = await standby('RET2', '2026-11-05');
    const fri = await standby('NEW', '2026-11-06');
    const res = await http.ok(close('2026-11-04T00:00', '2026-11-06T00:00'));
    expect(res.standbyRemoved).toBe(2);
    const status = async (e) => (await ctx.models.StandbyEntry.findById(e._id).lean()).status;
    expect([await status(wed), await status(thu), await status(fri)]).toEqual(['removed', 'removed', 'waiting']);
    expect(await count('AuditLog', { action: 'standby.closure_remove' })).toBe(2);
  });

  it('CLO-13 a part-day closure removes none; one ending at 10:00 next day removes the first day only', async () => {
    await standby('RET', '2026-11-04');
    expect((await http.ok(close('2026-11-04T09:00', '2026-11-04T12:00'))).standbyRemoved).toBe(0);
    await setup();
    const wed = await standby('RET', '2026-11-04');
    const thu = await standby('RET2', '2026-11-05');
    expect((await http.ok(close('2026-11-04T00:00', '2026-11-05T10:00'))).standbyRemoved).toBe(1);
    expect((await ctx.models.StandbyEntry.findById(wed._id).lean()).status).toBe('removed');
    expect((await ctx.models.StandbyEntry.findById(thu._id).lean()).status).toBe('waiting');
  });

  it('CLO-14 the cancelAppointments body is checked; sending it with nothing to cancel is a 409; an active hold is still refused', async () => {
    const ids = await book();
    const bad = async (cancelAppointments) => expect((await close(...WED, { cancelAppointments })).status).toBe(400);
    await bad({ appointmentIds: [], notifyClient: true });
    await bad({ appointmentIds: Array.from({ length: 51 }, () => new mongoose.Types.ObjectId().toString()), notifyClient: true });
    await bad({ appointmentIds: [ids[0], ids[0]], notifyClient: true });
    await bad({ appointmentIds: ids, notifyClient: true, extra: 1 });
    await bad({ appointmentIds: ids });
    const empty = await close('2026-11-06T09:00', '2026-11-06T12:00', { cancelAppointments: { appointmentIds: [ids[0]], notifyClient: true } });
    expectError(empty, 409, 'CLOSURE_CONFLICTS_WITH_APPOINTMENTS');
    expect(empty.body.error.details.appointmentIds).toEqual([]);
    await seedHold('2026-11-04T15:00', '2026-11-04T16:00', new Date(T0.getTime() + 20 * MINUTE));
    expectError(await close(...WED, { cancelAppointments: { appointmentIds: ids, notifyClient: true } }), 409, 'SLOT_UNAVAILABLE');
    expect(await count('Appointment', { status: 'cancelled' })).toBe(0);
  });
});

// Final review, Important 2: a closure never cancels a visit that has already started
describe('closing over a started visit (CLO-15)', () => {
  it('CLO-15 the 409 names the started ones; cancelAppointments including one is refused and nothing is written', async () => {
    const started = await http.ok(http.customerBook('RET', 'STY', '2026-11-04T09:00'));
    const later = await http.ok(http.customerBook('RET2', 'STY', '2026-11-04T14:00'));
    clock.set(tt('2026-11-04T09:30').getTime());
    const first = await close('2026-11-04T09:00', '2026-11-05T00:00');
    expectError(first, 409, 'CLOSURE_CONFLICTS_WITH_APPOINTMENTS');
    expect(first.body.error.details.appointmentIds.sort()).toEqual([started.id, later.id].sort());
    expect(first.body.error.details.startedIds).toEqual([started.id]);
    const confirm = await close('2026-11-04T09:00', '2026-11-05T00:00', { cancelAppointments: { appointmentIds: [started.id, later.id], notifyClient: true } });
    expectError(confirm, 409, 'CLOSURE_CONFLICTS_WITH_APPOINTMENTS');
    expect(confirm.body.error.details.startedIds).toEqual([started.id]);
    expect(await count('Appointment', { status: 'cancelled' })).toBe(0);
    expect(await count('Closure')).toBe(0);
    expect(await count('Outbox', { eventType: 'appointment.cancelled' })).toBe(0);
  });
});

// HOL-02..05: holiday closures (public holidays plan, Task 2). Boxing Day 2026 is Sat 26 Dec.
describe('holiday closures (HOL-02..05)', () => {
  const day = (date) => [`${date}T00:00`, `${new Date(Date.parse(`${date}T00:00Z`) + 86_400_000).toISOString().slice(0, 10)}T00:00`];
  const keptOpen = async () => (await ctx.models.BookingSettings.findById('booking').lean()).holidaysKeptOpen ?? [];

  it('HOL-02 a whole-day closure can carry its holidayKey; the public calendar shows its name', async () => {
    const res = await http.ok(close(...day('2026-12-26'), { publicLabel: 'Boxing Day', holidayKey: '2026-12-26' }));
    expect(res.holidayKey).toBe('2026-12-26');
    const salon = await request(app).get('/api/v1/salon');
    expect(salon.body.closures).toContainEqual(expect.objectContaining({ publicLabel: 'Boxing Day' }));
  });

  it('HOL-03 the holidayKey must be a fixed holiday and the closure exactly its salon day', async () => {
    const notHoliday = await close(...day('2026-12-24'), { holidayKey: '2026-12-24' });
    expectError(notHoliday, 400, 'VALIDATION_FAILED');
    expect(notHoliday.body.error.details.fields.map((f) => f.path)).toContain('holidayKey');
    const partDay = await close('2026-12-26T09:00', '2026-12-26T17:00', { holidayKey: '2026-12-26' });
    expectError(partDay, 400, 'VALIDATION_FAILED');
    expect(await count('Closure')).toBe(0);
  });

  it('HOL-04 a holiday is closed once', async () => {
    await http.ok(close(...day('2026-12-26'), { holidayKey: '2026-12-26' }));
    expectError(await close(...day('2026-12-26'), { holidayKey: '2026-12-26' }), 409, 'HOLIDAY_ALREADY_CLOSED');
    expect(await count('Closure')).toBe(1);
  });

  it('HOL-05 reopening any closure on a fixed holiday keeps that day open; other days add nothing', async () => {
    const boxing = await http.ok(close(...day('2026-12-26'), { holidayKey: '2026-12-26' }));
    expect((await reopen(boxing.id)).status).toBe(204);
    expect(await keptOpen()).toEqual(['2026-12-26']);

    const own = await http.ok(close('2026-12-25T10:00', '2026-12-25T12:00'));
    await reopen(own.id);
    expect(await keptOpen()).toEqual(['2026-12-26', '2026-12-25']);

    const eve = await http.ok(close(...day('2026-12-24')));
    await reopen(eve.id);
    expect(await keptOpen()).toEqual(['2026-12-26', '2026-12-25']);
  });

  // Owner ruling (01 §3.50, review Important 1): a cancelled trip gives its holidays back to the job
  it('HOL-05 reopening a closure across several days keeps none of its holidays open; the job closes them again', async () => {
    const span = await http.ok(close('2026-12-24T00:00', '2026-12-27T00:00'));
    await reopen(span.id);
    expect(await keptOpen()).toEqual([]);
    const { closed } = await holidays.ensureClosures();
    expect(closed).toEqual(expect.arrayContaining(['2026-12-25', '2026-12-26']));
  });
});

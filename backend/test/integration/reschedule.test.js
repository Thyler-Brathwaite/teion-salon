import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp } from '../support/buildApp.js';
import { startDb } from '../support/db.js';
import { seedFixtures } from '../support/seed.js';
import { bookingHttp, expectError } from '../support/bookingHttp.js';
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

async function setup({ hooks } = {}) {
  await ctx.reset();
  fx = await seedFixtures(ctx.models);
  clock = createFixedClock(T0);
  ({ app } = await buildBookingApp(ctx, { clock, hooks }));
}
beforeEach(() => setup());

const claimTimes = async (id) =>
  (await ctx.models.SlotClaim.find({ holderId: id }).sort({ slotStart: 1 }).lean()).map((c) => c.slotStart.toISOString().slice(11, 16));
const load = (id) => ctx.models.Appointment.findById(id).lean();

describe('reschedule (RSC)', () => {
  it('RSC-00 customers have no reschedule route (404)', async () => {
    const appt = await http.ok(http.customerBook('RET', 'STY', '2026-11-04T10:00'));
    const res = await request(app).post(`/api/v1/me/appointments/${appt.id}/reschedule`).set('x-test-user', 'user_ret').send({});
    expect(res.status).toBe(404);
  });

  it('RSC-01 the owner moves A from 10:00 to 14:00: same id, history entry, old claims gone, new claims present, notified, audited', async () => {
    const appt = await http.ok(http.customerBook('RET', 'STY', '2026-11-04T10:00'));
    const res = await http.ok(http.reschedule(appt.id, '2026-11-04T14:00'), 200);
    expect(res).toMatchObject({ id: appt.id, startAt: '2026-11-04T18:00:00.000Z', endAt: '2026-11-04T19:00:00.000Z', blockEndAt: '2026-11-04T19:15:00.000Z' });
    expect(res.rescheduleHistory).toEqual([
      { at: T0.toISOString(), byActorType: 'owner', fromStartAt: '2026-11-04T14:00:00.000Z', toStartAt: '2026-11-04T18:00:00.000Z' },
    ]);
    expect(await claimTimes(appt.id)).toEqual(['18:00', '18:15', '18:30', '18:45', '19:00']);
    const rows = await ctx.models.Outbox.find({ eventType: 'appointment.rescheduled' }).lean();
    expect(rows.map((r) => r.recipient.kind).sort()).toEqual(['client', 'owner']);
    expect(await ctx.models.AuditLog.countDocuments({ action: 'appointment.reschedule', entityId: appt.id })).toBe(1);
    expect((await load(appt.id)).createdAt.toISOString()).toBe(T0.toISOString());
  });

  it('RSC-01 is one transaction: a failure after the old claims are released changes nothing', async () => {
    await setup({
      hooks: {
        afterClaimRelease: () => {
          throw new Error('crash between release and insert');
        },
      },
    });
    const appt = await http.ok(http.customerBook('RET', 'STY', '2026-11-04T10:00'));
    expect((await http.reschedule(appt.id, '2026-11-04T14:00')).status).toBe(500);
    expect((await load(appt.id)).startAt.toISOString()).toBe('2026-11-04T14:00:00.000Z');
    expect(await claimTimes(appt.id)).toEqual(['14:00', '14:15', '14:30', '14:45', '15:00']);
    expect(await ctx.models.Outbox.countDocuments({ eventType: 'appointment.rescheduled' })).toBe(0);
  });

  it('RSC-02 moving onto another booking → 409; A unchanged, claims included', async () => {
    const a = await http.ok(http.customerBook('RET', 'STY', '2026-11-04T10:00'));
    await http.ok(http.customerBook('RET2', 'STY', '2026-11-04T14:00'));
    expectError(await http.reschedule(a.id, '2026-11-04T14:00'), 409, 'SLOT_UNAVAILABLE');
    expect((await load(a.id)).startAt.toISOString()).toBe('2026-11-04T14:00:00.000Z');
    expect(await claimTimes(a.id)).toEqual(['14:00', '14:15', '14:30', '14:45', '15:00']);
  });

  it('RSC-02b moving onto its own old time works (its claims are released first)', async () => {
    const a = await http.ok(http.customerBook('RET', 'STY', '2026-11-04T10:00'));
    await http.ok(http.reschedule(a.id, '2026-11-04T10:30'), 200);
    expect(await claimTimes(a.id)).toEqual(['14:30', '14:45', '15:00', '15:15', '15:30']);
  });

  it('RSC-03 the same rules as booking: past, closed day, beyond the horizon', async () => {
    const a = await http.ok(http.customerBook('RET', 'STY', '2026-11-20T10:00'));
    expectError(await http.reschedule(a.id, '2026-11-02T07:00'), 422, 'SLOT_IN_PAST');
    expectError(await http.reschedule(a.id, '2026-11-10T10:00'), 422, 'OUTSIDE_OPENING_HOURS');
    expectError(await http.reschedule(a.id, '2027-02-03T10:00'), 422, 'OUTSIDE_BOOKING_HORIZON');
    const overrides = [{ rule: 'OUTSIDE_OPENING_HOURS', reason: 'Tuesday favour' }];
    const moved = await http.ok(http.reschedule(a.id, '2026-11-10T10:00', { overrides }), 200);
    expect(moved.policyOverrides).toEqual(overrides);
  });

  it('a reschedule keeps the booked length even if the service changed since', async () => {
    const a = await http.ok(http.customerBook('RET', 'STY', '2026-11-04T10:00'));
    await ctx.models.Service.updateOne({ _id: fx.services.STY._id }, { durationMinutes: 90 });
    const moved = await http.ok(http.reschedule(a.id, '2026-11-05T10:00'), 200);
    expect(moved.endAt).toBe('2026-11-05T15:00:00.000Z');
    expect(moved.blockEndAt).toBe('2026-11-05T15:15:00.000Z');
  });

  it('the same appointment can be moved twice, then cancelled: one notification per event', async () => {
    const a = await http.ok(http.customerBook('RET', 'STY', '2026-11-20T10:00'));
    await http.ok(http.reschedule(a.id, '2026-11-20T12:00'), 200);
    await http.ok(http.reschedule(a.id, '2026-11-20T14:00'), 200);
    await http.ok(http.ownerCancel(a.id), 200);
    const count = (eventType) => ctx.models.Outbox.countDocuments({ eventType });
    expect(await count('appointment.created')).toBe(2);
    expect(await count('appointment.rescheduled')).toBe(4);
    expect(await count('appointment.cancelled')).toBe(2);
  });

  it('a cancelled appointment cannot be rescheduled (409)', async () => {
    const a = await http.ok(http.customerBook('RET', 'STY', '2026-11-20T10:00'));
    await http.ok(http.ownerCancel(a.id), 200);
    expectError(await http.reschedule(a.id, '2026-11-21T10:00'), 409, 'INVALID_STATE_TRANSITION');
  });

  it("CAN-04c rescheduling doesn't reset the customer's 48 h-after-booking window", async () => {
    const a = await http.ok(http.customerBook('RET', 'STY', '2026-11-20T10:00'));
    clock.set(T0.getTime() + 24 * HOUR);
    await http.ok(http.reschedule(a.id, '2026-11-20T12:00'), 200);
    clock.set(T0.getTime() + 49 * HOUR);
    const res = await http.customerCancel('RET', a.id);
    expectError(res, 422, 'CANCELLATION_WINDOW_CLOSED');
    expect(res.body.error.details.reason).toBe('after_booking_window');
  });
});

describe('complete and no-show (HIS-05, CLI-11)', () => {
  it('HIS-05 an appointment that has not started cannot get an outcome (409)', async () => {
    const a = await http.ok(http.customerBook('RET', 'STY', '2026-11-04T10:00'));
    expectError(await http.outcome(a.id, 'complete'), 409, 'INVALID_STATE_TRANSITION');
    expectError(await http.outcome(a.id, 'no-show'), 409, 'INVALID_STATE_TRANSITION');
  });

  it('completing after the start: completed, claims released, audited', async () => {
    const a = await http.ok(http.customerBook('RET', 'STY', '2026-11-04T10:00'));
    clock.set(tt('2026-11-04T11:00'));
    const res = await http.ok(http.outcome(a.id, 'complete'), 200);
    expect(res).toMatchObject({ status: 'completed', outcome: { at: tt('2026-11-04T11:00').toISOString() } });
    expect(await ctx.models.SlotClaim.countDocuments({ holderId: a.id })).toBe(0);
    expect(await ctx.models.AuditLog.countDocuments({ action: 'appointment.complete', entityId: a.id })).toBe(1);
  });

  it('CLI-11 completing a new client\'s appointment makes them returning, in the same transaction', async () => {
    const overrides = [{ rule: 'NEW_CLIENT_WINDOW_CLOSED', reason: 'Teion invited her' }];
    const a = await http.ok(http.ownerBook('NEW', 'STY', '2026-11-04T10:00', { overrides }));
    clock.set(tt('2026-11-04T11:00'));
    await http.ok(http.outcome(a.id, 'complete'), 200);
    expect((await ctx.models.Client.findById(fx.clients.NEW._id).lean()).tier).toBe('returning');
  });

  it('a no-show leaves the tier alone; the owner can correct completed ⇄ no-show; a cancelled one → 409', async () => {
    const a = await http.ok(http.ownerBook('NEW', 'STY', '2026-11-04T10:00', { overrides: [{ rule: 'NEW_CLIENT_WINDOW_CLOSED', reason: 'x' }] }));
    const b = await http.ok(http.customerBook('RET', 'STY', '2026-11-20T10:00'));
    clock.set(tt('2026-11-04T11:00'));
    expect((await http.ok(http.outcome(a.id, 'no-show'), 200)).status).toBe('no_show');
    expect((await ctx.models.Client.findById(fx.clients.NEW._id).lean()).tier).toBe('new');
    expect((await http.ok(http.outcome(a.id, 'complete'), 200)).status).toBe('completed');
    // FE-ADM-73 reads this: switching back to no-show keeps them returning, and the answer says so (owner, 2026-12-22)
    expect(await http.ok(http.outcome(a.id, 'no-show'), 200)).toMatchObject({ status: 'no_show', client: { tier: 'returning' } });
    expect((await ctx.models.Client.findById(fx.clients.NEW._id).lean()).tier).toBe('returning');

    await http.ok(http.ownerCancel(b.id), 200);
    clock.set(tt('2026-11-21T10:00'));
    expectError(await http.outcome(b.id, 'complete'), 409, 'INVALID_STATE_TRANSITION');
  });

  it('an unknown appointment → 404', async () => {
    expectError(await http.outcome('64b000000000000000000000', 'complete'), 404, 'NOT_FOUND');
  });
});

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { reconcile } from '../../src/domain/reconciliation.js';
import { startDb } from '../support/db.js';
import { createBarrier } from '../support/barrier.js';
import { startTwoApps, activeReservations, overlappingPairs } from '../support/twoApps.js';
import { tt } from '../support/fixtures.js';
import { OWNER } from '../support/buildApp.js';

let ctx;
beforeAll(async () => {
  ctx = await startDb();
});
afterAll(async () => {
  await ctx?.stop();
});

const count = (model, filter = {}) => ctx.models[model].countDocuments(filter);
const codes = (responses) => responses.map((r) => (r.status < 300 ? r.status : `${r.status} ${r.body.error?.code}`)).sort();
const claimTimes = async (filter = {}) => (await ctx.models.SlotClaim.find(filter).sort({ slotStart: 1 }).lean()).map((c) => c.slotStart.toISOString());
const times = (day, ...hhmm) => hhmm.map((t) => tt(`${day}T${t}`).toISOString());

// Both operations reach the hook before either writes, so they really overlap
function overlap(env, hook0, hook1 = hook0) {
  const barrier = createBarrier(2);
  env.hooks[0][hook0] = () => barrier.wait();
  env.hooks[1][hook1] = () => barrier.wait();
  return barrier;
}

async function expectConsistent(env) {
  const now = env.clock.now();
  expect(overlappingPairs(await activeReservations(ctx.models, now))).toEqual([]);
  expect(await reconcile({ models: ctx.models, now })).toMatchObject({ count: 0 });
}

async function waitingEntry(fx, name, preferredDate) {
  return ctx.models.StandbyEntry.create({
    clientId: fx.clients[name]._id,
    serviceId: fx.services.STY._id,
    serviceName: 'Service STY',
    preferredDate,
    removeAt: new Date(tt(`${preferredDate}T00:00`).getTime() - 48 * 3_600_000),
    status: 'waiting',
    addedBy: 'client',
  });
}

describe('concurrency (08 §7)', () => {
  it('CON-01 20 parallel bookings of one slot across 2 instances → exactly one 201, nineteen 409 SLOT_UNAVAILABLE', async () => {
    const env = await startTwoApps(ctx, { extraClients: 20 });
    const names = Object.keys(env.fx.clients).filter((n) => /^C\d+$/.test(n));
    const responses = await Promise.all(names.map((name, i) => env.customerBook(i % 2, name, 'STY', '2026-11-04T10:00')));

    expect(codes(responses)).toEqual([201, ...Array(19).fill('409 SLOT_UNAVAILABLE')]);
    expect(await count('Appointment')).toBe(1);
    expect(await count('SlotClaim')).toBe(5);
    await expectConsistent(env);
  });

  it('CON-02 overlapping WIG 10:00 and Z60 11:00, both past validation before either claims → one 201, one 409; claims are the winner’s', async () => {
    const env = await startTwoApps(ctx);
    const barrier = createBarrier(2);
    env.hooks[0].beforeClaimInsert = env.hooks[1].beforeClaimInsert = () => barrier.wait();
    const [wig, z60] = await Promise.all([env.customerBook(0, 'RET', 'WIG', '2026-11-04T10:00'), env.customerBook(1, 'RET2', 'Z60', '2026-11-04T11:00')]);

    expect(codes([wig, z60])).toEqual([201, '409 SLOT_UNAVAILABLE']);
    const winner = wig.status === 201 ? wig : z60;
    expect(await claimTimes()).toEqual(
      winner === wig ? times('2026-11-04', '10:00', '10:15', '10:30', '10:45', '11:00', '11:15', '11:30', '11:45', '12:00') : times('2026-11-04', '11:00', '11:15', '11:30', '11:45'),
    );
    expect(await claimTimes({ holderId: winner.body.id })).toHaveLength(winner === wig ? 9 : 4);
    await expectConsistent(env);
  });

  it('CON-03 the same key and body sent to both instances at once → one appointment; the replay is 201', async () => {
    const env = await startTwoApps(ctx);
    const key = randomUUID();
    const both = await Promise.all([env.customerBook(0, 'RET', 'STY', '2026-11-04T10:00', key), env.customerBook(1, 'RET', 'STY', '2026-11-04T10:00', key)]);

    expect([['201', '201'].join(), ['201', '409 REQUEST_IN_PROGRESS'].join()]).toContain(codes(both).map(String).join());
    const replay = await env.customerBook(0, 'RET', 'STY', '2026-11-04T10:00', key);
    expect(replay.status).toBe(201);
    expect(replay.body.id).toBe(both.find((r) => r.status === 201).body.id);
    expect(await count('Appointment')).toBe(1);
  });

  it('CON-04 a booking and a closure over it in parallel → exactly one succeeds, the other 409', async () => {
    const env = await startTwoApps(ctx);
    const barrier = overlap(env, 'beforeClaimInsert');
    const [booking, closure] = await Promise.all([env.customerBook(0, 'RET', 'STY', '2026-11-04T10:00'), env.closure(1, '2026-11-04T09:00', '2026-11-04T12:00')]);

    expect(barrier.arrived).toBeGreaterThanOrEqual(2);
    expect([booking.status, closure.status].sort()).toEqual([201, 409]);
    expect((await count('Appointment')) + (await count('Closure'))).toBe(1);
    await expectConsistent(env);
  });

  // Follow-up D (CLO-12's race): a closure that cancels what the owner saw, racing a new booking in its range
  it('CON-04b a closure cancelling its confirmed set races a booking into its range → one wins; a lost closure cancels nothing', async () => {
    const env = await startTwoApps(ctx);
    const seen = await env.customerBook(0, 'RET', 'STY', '2026-11-04T10:00');
    expect(seen.status).toBe(201);
    const barrier = overlap(env, 'beforeClaimInsert');
    const [booking, closure] = await Promise.all([
      env.customerBook(0, 'RET2', 'STY', '2026-11-04T14:00'),
      env.post(1, '/admin/closures', OWNER, {
        startAt: tt('2026-11-04T09:00').toISOString(),
        endAt: tt('2026-11-04T17:00').toISOString(),
        cancelAppointments: { appointmentIds: [seen.body.id], notifyClient: true },
      }),
    ]);

    expect(barrier.arrived).toBeGreaterThanOrEqual(2);
    expect([booking.status, closure.status].sort()).toEqual([201, 409]);
    const first = await ctx.models.Appointment.findById(seen.body.id).lean();
    if (closure.status === 409) {
      expect(first.status).toBe('confirmed');
      expect(await count('Closure')).toBe(0);
    } else {
      expect(first.status).toBe('cancelled');
      expect(await count('Appointment', { status: 'confirmed' })).toBe(0);
    }
    await expectConsistent(env);
  });

  it('CON-05 a freed slot: online booking vs the owner booking a standby client into it → one appointment, loser 409', async () => {
    const env = await startTwoApps(ctx);
    const first = await env.customerBook(0, 'RET2', 'STY', '2026-11-04T10:00');
    expect((await env.ownerCancel(0, first.body.id)).status).toBe(200);
    const entry = await waitingEntry(env.fx, 'RET', '2026-11-06');
    const barrier = overlap(env, 'beforeClaimInsert');

    const [online, owner] = await Promise.all([env.customerBook(0, 'RET2', 'STY', '2026-11-04T10:00'), env.ownerBook(1, 'RET', 'STY', '2026-11-04T10:00', { standbyEntryId: String(entry._id) })]);

    expect(barrier.arrived).toBeGreaterThanOrEqual(2);
    expect(codes([online, owner])).toEqual([201, '409 SLOT_UNAVAILABLE']);
    expect(await count('Appointment', { status: 'confirmed' })).toBe(1);
    // The standby entry is booked only if the owner won
    expect((await ctx.models.StandbyEntry.findById(entry._id).lean()).status).toBe(owner.status === 201 ? 'booked' : 'waiting');
    await expectConsistent(env);
  });

  it('CON-06 owner cancel vs owner reschedule of one appointment → a serial outcome; claims match the result', async () => {
    const env = await startTwoApps(ctx);
    const appt = (await env.customerBook(0, 'RET', 'STY', '2026-11-04T10:00')).body;
    const barrier = overlap(env, 'beforeStateWrite');
    const [cancel, move] = await Promise.all([env.ownerCancel(0, appt.id), env.reschedule(1, appt.id, '2026-11-04T14:00')]);
    expect(barrier.arrived).toBeGreaterThanOrEqual(2);

    // Serial orders: cancel first → the reschedule is 409; reschedule first →
    // the cancel (which names no version) cancels the moved appointment.
    expect(cancel.status).toBe(200);
    expect([200, '409 INVALID_STATE_TRANSITION']).toContain(codes([move])[0]);
    expect((await ctx.models.Appointment.findById(appt.id).lean()).status).toBe('cancelled');
    expect(await count('SlotClaim')).toBe(0);
    await expectConsistent(env);
  });

  it('CON-09 rescheduling A into B’s time while B is being cancelled → either outcome, never overlapping claims', async () => {
    const env = await startTwoApps(ctx);
    const a = (await env.customerBook(0, 'RET', 'STY', '2026-11-04T10:00')).body;
    const b = (await env.customerBook(0, 'RET2', 'STY', '2026-11-04T13:00')).body;
    const barrier = overlap(env, 'beforeStateWrite');
    const [move, cancel] = await Promise.all([env.reschedule(0, a.id, '2026-11-04T13:00'), env.ownerCancel(1, b.id)]);
    expect(barrier.arrived).toBeGreaterThanOrEqual(2);

    expect(cancel.status).toBe(200);
    expect(codes([move])).toEqual([move.status === 200 ? 200 : '409 SLOT_UNAVAILABLE']);
    await expectConsistent(env);
  });

  it('CON-10 50 parallel bookings across 10 days → only 201/409, no 503, p95 under 1 s', async () => {
    const env = await startTwoApps(ctx, { extraClients: 50 });
    const days = ['2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-09', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-14', '2026-11-16'];
    const starts = ['09:00', '10:00', '11:00', '12:00', '13:00'];
    const names = Object.keys(env.fx.clients).filter((n) => /^C\d+$/.test(n));
    const timed = await Promise.all(
      names.map(async (name, i) => {
        const started = performance.now();
        // Two clients per (day, start) pair on average, so some requests collide
        const res = await env.customerBook(i % 2, name, 'STY', `${days[i % 10]}T${starts[(i * 7) % 5]}`);
        return { res, ms: performance.now() - started };
      }),
    );

    expect(new Set(timed.map((t) => t.res.status))).toSatisfy((set) => [...set].every((s) => s === 201 || s === 409));
    const ms = timed.map((t) => t.ms).sort((x, y) => x - y);
    const p95 = ms[Math.ceil(0.95 * ms.length) - 1];
    // CI runners are shared and slower; the 1 s target is for a local run (08 CON-10)
    expect(p95).toBeLessThan(process.env.CI ? 3_000 : 1_000);
    await expectConsistent(env);
  });

  it('BKG-10b a client with 2 upcoming books 2 more free times in parallel → one 201, one 409 LIMIT_REACHED', async () => {
    const env = await startTwoApps(ctx);
    for (const day of ['2026-11-05', '2026-11-06']) expect((await env.customerBook(0, 'RET', 'STY', `${day}T10:00`)).status).toBe(201);
    const both = await Promise.all([env.customerBook(0, 'RET', 'STY', '2026-11-07T10:00'), env.customerBook(1, 'RET', 'STY', '2026-11-09T10:00')]);

    expect(codes(both)).toEqual([201, '409 LIMIT_REACHED']);
    expect(both.find((r) => r.status === 409).body.error.details).toMatchObject({ limit: 'max_upcoming' });
    expect(await count('Appointment', { status: 'confirmed' })).toBe(3);
  });

  it('CAN-10 a customer cancels one appointment twice in parallel → one 200, one 409; one set of cancellation emails', async () => {
    const env = await startTwoApps(ctx);
    const appt = (await env.customerBook(0, 'RET', 'STY', '2026-11-06T10:00')).body;
    const barrier = overlap(env, 'beforeStateWrite');
    const both = await Promise.all([env.customerCancel(0, 'RET', appt.id), env.customerCancel(1, 'RET', appt.id)]);
    expect(barrier.arrived).toBeGreaterThanOrEqual(2);

    expect(codes(both)).toEqual([200, '409 INVALID_STATE_TRANSITION']);
    expect(await count('SlotClaim')).toBe(0);
    expect(await count('Outbox', { eventType: 'appointment.cancelled' })).toBe(2); // client + owner, once
    expect(await count('AuditLog', { action: 'appointment.cancel' })).toBe(1);
  });

  it.each([
    ['1 ms before', -1],
    ['exactly at', 0],
    ['1 ms after', 1],
  ])('HLD-05 %s the hold expires: customer booking vs owner conversion in parallel → exactly 1 appointment', async (_label, offset) => {
    const env = await startTwoApps(ctx);
    const hold = (await env.hold(0, 'STY', '2026-11-04T10:00')).body.hold;
    env.clock.set(new Date(new Date(hold.expiresAt).getTime() + offset));

    const [online, convert] = await Promise.all([env.customerBook(0, 'RET2', 'STY', '2026-11-04T10:00'), env.ownerBook(1, 'RET', 'STY', '2026-11-04T10:00', { holdId: hold.id })]);

    expect([online.status, convert.status].filter((s) => s === 201)).toHaveLength(1);
    expect(await count('Appointment')).toBe(1);
    // Before expiry only the conversion can win; from expiry on, only the customer
    expect(offset < 0 ? convert.status : online.status).toBe(201);
    await expectConsistent(env);
  });

  it('SBY-10b no hold: a customer books the freed slot first, then the owner books the standby candidate → owner 409; 1 appointment', async () => {
    const env = await startTwoApps(ctx);
    const first = await env.customerBook(0, 'RET2', 'STY', '2026-11-04T10:00');
    expect((await env.ownerCancel(0, first.body.id)).status).toBe(200);
    const entry = await waitingEntry(env.fx, 'RET', '2026-11-06');

    expect((await env.customerBook(0, 'RET2', 'STY', '2026-11-04T10:00')).status).toBe(201);
    const owner = await env.ownerBook(1, 'RET', 'STY', '2026-11-04T10:00', { standbyEntryId: String(entry._id) });

    expect(codes([owner])).toEqual(['409 SLOT_UNAVAILABLE']);
    expect(await count('Appointment', { status: 'confirmed' })).toBe(1);
    expect((await ctx.models.StandbyEntry.findById(entry._id).lean()).status).toBe('waiting');
  });
});

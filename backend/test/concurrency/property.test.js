import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fc from 'fast-check';
import { reconcile } from '../../src/domain/reconciliation.js';
import { startDb } from '../support/db.js';
import { startTwoApps, activeReservations, overlappingPairs } from '../support/twoApps.js';
import { MINUTE } from '../support/fixtures.js';

let ctx;
beforeAll(async () => {
  ctx = await startDb();
});
afterAll(async () => {
  await ctx?.stop();
});

// Two days and half-hour starts keep the space small, so operations collide.
const DAYS = ['2026-11-04', '2026-11-05'];
const STARTS = ['09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '12:00', '13:00', '14:00', '15:00'];
const CLIENTS = ['RET', 'RET2', 'C01', 'C02'];
const SERVICES = ['STY', 'WIG', 'Z60'];

const at = fc.record({ day: fc.constantFrom(...DAYS), start: fc.constantFrom(...STARTS) });
const local = ({ day, start }) => `${day}T${start}`;
// Salon time is a fixed UTC−4 (see fixtures.tt)
const toLocal = (iso) => new Date(new Date(iso).getTime() - 240 * MINUTE).toISOString().slice(0, 16);
const pick = fc.nat(); // index into the ids seen so far
const op = fc.oneof(
  fc.record({ kind: fc.constant('book'), client: fc.constantFrom(...CLIENTS), service: fc.constantFrom(...SERVICES), at, owner: fc.boolean() }),
  fc.record({ kind: fc.constant('cancel'), pick }),
  fc.record({ kind: fc.constant('reschedule'), pick, at }),
  fc.record({ kind: fc.constant('closure'), at, hours: fc.constantFrom(1, 2) }),
  fc.record({ kind: fc.constant('hold'), service: fc.constantFrom(...SERVICES), at }),
  fc.record({ kind: fc.constant('release'), pick }),
  fc.record({ kind: fc.constant('convert'), pick, client: fc.constantFrom(...CLIENTS) }),
  fc.record({ kind: fc.constant('advance'), minutes: fc.constantFrom(5, 10, 21) }),
);

// Runs one operation on instance i; returns the response (or null for a clock step).
async function apply(env, seen, step, i) {
  const nth = (list) => (list.length ? list[step.pick % list.length] : null);
  switch (step.kind) {
    case 'book': {
      const res = step.owner ? await env.ownerBook(i, step.client, step.service, local(step.at)) : await env.customerBook(i, step.client, step.service, local(step.at));
      if (res.status === 201) seen.appointments.push(res.body.id);
      return res;
    }
    case 'cancel':
      return nth(seen.appointments) && env.ownerCancel(i, nth(seen.appointments));
    case 'reschedule':
      return nth(seen.appointments) && env.reschedule(i, nth(seen.appointments), local(step.at));
    case 'closure': {
      const [h, m] = step.at.start.split(':').map(Number);
      const end = `${String(h + step.hours).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      return env.closure(i, local(step.at), `${step.at.day}T${end}`);
    }
    case 'hold': {
      const res = await env.hold(i, step.service, local(step.at));
      if (res.status === 201) seen.holds.push(res.body.hold);
      return res;
    }
    case 'release':
      return nth(seen.holds) && env.releaseHold(i, nth(seen.holds).id);
    case 'convert': {
      const hold = nth(seen.holds);
      if (!hold) return null;
      const service = Object.keys(env.fx.services).find((key) => String(env.fx.services[key]._id) === String(hold.serviceId)) ?? 'STY';
      const res = await env.ownerBook(i, step.client, service, toLocal(hold.startAt), { holdId: hold.id });
      if (res.status === 201) seen.appointments.push(res.body.id);
      return res;
    }
    case 'advance':
      env.clock.advance(step.minutes * MINUTE);
      return null;
  }
}

describe('CON-08 random operation sequences across 2 instances', () => {
  it('never overlap, always reconcile to 0 and never exceed the cap of 3 upcoming', async () => {
    const statuses = {};
    await fc.assert(
      fc.asyncProperty(fc.array(fc.array(op, { minLength: 1, maxLength: 3 }), { minLength: 1, maxLength: 8 }), async (batches) => {
        const env = await startTwoApps(ctx, { extraClients: 2 });
        const seen = { appointments: [], holds: [] };
        for (const batch of batches) {
          // Each batch runs in parallel, alternating instances
          const responses = await Promise.all(batch.map((step, i) => apply(env, seen, step, i % 2)));
          for (const res of responses.filter(Boolean)) {
            expect(res.status, JSON.stringify(res.body)).not.toBe(500);
            statuses[res.status] = (statuses[res.status] ?? 0) + 1;
          }
        }

        const now = env.clock.now();
        expect(overlappingPairs(await activeReservations(ctx.models, now))).toEqual([]);
        expect(await reconcile({ models: ctx.models, now })).toMatchObject({ count: 0 });
        const upcoming = (await ctx.models.Appointment.find({ status: 'confirmed' }).lean()).filter((a) => a.endAt > now);
        const perClient = Object.groupBy(upcoming, (a) => String(a.clientId));
        for (const list of Object.values(perClient)) expect(list.length).toBeLessThanOrEqual(3);
      }),
      { numRuns: 30 },
    );
    // Not vacuous: the runs both wrote and collided
    expect(statuses[201]).toBeGreaterThan(0);
    expect(statuses[409]).toBeGreaterThan(0);
  });
});

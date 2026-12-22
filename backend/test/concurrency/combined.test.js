import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { startDb } from '../support/db.js';
import { createBarrier } from '../support/barrier.js';
import { startTwoApps } from '../support/twoApps.js';
import { OWNER } from '../support/buildApp.js';
import { clerkIdOf } from '../support/seed.js';
import { tt } from '../support/fixtures.js';

// Pricing part 1, Review Focus 1: a longer owner block claims every granule in
// its transaction, so a client booking inside it at the same moment can't land.
let ctx;
beforeAll(async () => {
  ctx = await startDb();
});
afterAll(async () => {
  await ctx?.stop();
});

const codes = (responses) => responses.map((r) => (r.status < 300 ? r.status : `${r.status} ${r.body.error?.code}`)).sort();

describe('several services in one block under concurrency', () => {
  it('★CON-11: the owner books WIG + MKO (300 + 15) at 09:00 while a client books 13:00 → exactly one commits; no granule is claimed twice', async () => {
    const env = await startTwoApps(ctx);
    const barrier = createBarrier(2);
    env.hooks[0].beforeClaimInsert = env.hooks[1].beforeClaimInsert = () => barrier.wait();

    const owner = request(env.apps[0])
      .post('/api/v1/admin/appointments')
      .set('x-test-user', OWNER)
      .set('Idempotency-Key', randomUUID())
      .send({ clientId: String(env.fx.clients.RET._id), serviceIds: [String(env.fx.services.WIG._id), String(env.fx.services.MKO._id)], startAt: tt('2026-11-04T09:00').toISOString(), notifyClient: false });
    const client = request(env.apps[1])
      .post('/api/v1/me/appointments')
      .set('x-test-user', clerkIdOf('RET2'))
      .set('Idempotency-Key', randomUUID())
      .send({ serviceId: String(env.fx.services.STY._id), startAt: tt('2026-11-04T13:00').toISOString() });
    const [a, b] = await Promise.all([owner, client]);

    expect(barrier.arrived).toBeGreaterThanOrEqual(2);
    expect(codes([a, b])).toEqual([201, '409 SLOT_UNAVAILABLE']);
    const winner = a.status === 201 ? a : b;
    const claims = await ctx.models.SlotClaim.find().lean();
    expect(new Set(claims.map((c) => c.slotStart.getTime())).size).toBe(claims.length);
    expect(claims.every((c) => String(c.holderId) === winner.body.id)).toBe(true);
    // 09:00–14:15 is 21 granules; 13:00–14:15 (STY 60 + 15) is 5
    expect(claims).toHaveLength(winner === a ? 21 : 5);
    expect(await ctx.models.Appointment.countDocuments({ status: 'confirmed' })).toBe(1);
  });
});

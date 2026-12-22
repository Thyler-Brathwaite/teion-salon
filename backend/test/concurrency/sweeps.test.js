import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp, OWNER } from '../support/buildApp.js';
import { startDb } from '../support/db.js';
import { seedFixtures } from '../support/seed.js';
import { T0, MINUTE } from '../support/fixtures.js';

let ctx;
beforeAll(async () => {
  ctx = await startDb();
});
afterAll(async () => {
  await ctx?.stop();
});

describe('sweeps (F-JOB-01)', () => {
  it('two instances sweep standby and holds in parallel: no errors, everything expired once', async () => {
    await ctx.reset();
    const fx = await seedFixtures(ctx.models);
    const clock = createFixedClock(T0);
    const envs = [await buildBookingApp(ctx, { clock }), await buildBookingApp(ctx, { clock })];

    for (let i = 0; i < 3; i += 1) {
      await ctx.models.StandbyEntry.create({
        clientId: fx.clients.RET._id,
        serviceId: fx.services.STY._id,
        serviceName: 'Service STY',
        preferredDate: `2026-11-${20 + i}`,
        removeAt: new Date(T0.getTime() - 1),
        status: 'waiting',
        addedBy: 'client',
      });
    }
    const holds = [];
    for (let i = 0; i < 2; i += 1) {
      const startAt = new Date(T0.getTime() + (24 * 60 + i * 120) * MINUTE);
      const expiresAt = new Date(T0.getTime() - 1);
      const doc = await ctx.models.OwnerHold.create({ startAt, blockEndAt: new Date(startAt.getTime() + 30 * MINUTE), serviceId: fx.services.STY._id, status: 'active', expiresAt, createdByClerkUserId: OWNER });
      await ctx.models.SlotClaim.insertMany([0, 15].map((m) => ({ resourceId: 'teion', slotStart: new Date(startAt.getTime() + m * MINUTE), holderType: 'owner_hold', holderId: doc._id, expiresAt })));
      holds.push(doc);
    }

    const round = () => Promise.allSettled(envs.flatMap((e) => [e.standby.sweep(), e.booking.sweepExpiredHolds()]));
    const first = await round();
    expect(first.filter((r) => r.status === 'rejected').map((r) => r.reason?.code ?? r.reason?.message)).toEqual([]);
    const sum = (rs, k) => rs.filter((r) => r.status === 'fulfilled' && r.value && k in r.value).reduce((n, r) => n + r.value[k], 0);
    expect(sum(first, 'expired')).toBe(5);

    expect(await ctx.models.StandbyEntry.countDocuments({ status: 'expired' })).toBe(3);
    expect(await ctx.models.OwnerHold.countDocuments({ status: 'expired' })).toBe(2);
    expect(await ctx.models.SlotClaim.countDocuments({ holderType: 'owner_hold' })).toBe(0);

    const second = await round();
    expect(second.every((r) => r.status === 'fulfilled' && r.value.expired === 0)).toBe(true);
  });
});

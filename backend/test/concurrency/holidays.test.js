import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp } from '../support/buildApp.js';
import { startDb } from '../support/db.js';
import { seedFixtures } from '../support/seed.js';
import { T0 } from '../support/fixtures.js';

let ctx;
beforeAll(async () => {
  ctx = await startDb();
});
afterAll(async () => {
  await ctx?.stop();
});

// CON-HOL-01: local and staging share one database, so two servers can run the holiday job at once
describe('holiday job on two servers (CON-HOL-01)', () => {
  it('both runs finish; each holiday is closed exactly once', async () => {
    await ctx.reset();
    await seedFixtures(ctx.models);
    const clock = createFixedClock(T0);
    const envs = [await buildBookingApp(ctx, { clock }), await buildBookingApp(ctx, { clock })];
    const results = await Promise.all(envs.map((e) => e.holidays.ensureClosures()));
    const closed = results.flatMap((r) => r.closed).sort();
    expect(closed).toEqual(['2026-12-25', '2026-12-26', '2027-01-01']);
    const rows = await ctx.models.Closure.find({}).lean();
    expect(rows.map((c) => c.holidayKey).sort()).toEqual(['2026-12-25', '2026-12-26', '2027-01-01']);
    const claims = await ctx.models.SlotClaim.countDocuments({ holderType: 'block' });
    expect(claims).toBe(3 * 96);
  });
});

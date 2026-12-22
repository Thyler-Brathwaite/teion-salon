import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp, buildSender } from '../support/buildApp.js';
import { bookingHttp } from '../support/bookingHttp.js';
import { createBarrier } from '../support/barrier.js';
import { startDb } from '../support/db.js';
import { seedFixtures } from '../support/seed.js';
import { createRecorderMailer } from '../support/recorderMailer.js';
import { T0 } from '../support/fixtures.js';

let ctx;
let fx;
let clock;
let mailer;
let http;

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
  mailer = createRecorderMailer();
  const env = await buildBookingApp(ctx, { clock, env: { OWNER_NOTIFY_EMAIL: 'owner@example.com' } });
  http = bookingHttp(() => ({ app: env.app, fx }));
});

// Mon, Wed-Sat only; ten distinct open days
const DAYS = ['2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-09', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-14', '2026-11-16'];

describe('outbox sender concurrency (08 §10)', () => {
  it('NTF-03 two senders racing on ten rows send each exactly once', async () => {
    // NEW is closed to bookings outside a window, so the owner overrides it
    const clients = ['RET', 'RET2', 'WALK', 'NEW']; // each client may hold 3 upcoming bookings
    for (const [i, day] of DAYS.entries()) await http.ok(http.ownerBook(clients[i % 4], 'STY', `${day}T10:00`, { notifyClient: false, overrides: [{ rule: 'NEW_CLIENT_WINDOW_CLOSED', reason: 'Teion invited her' }] }));
    expect(await ctx.models.Outbox.countDocuments({ status: 'pending' })).toBe(10);

    const barrier = createBarrier(2);
    const hooks = { beforeSend: () => barrier.wait() };
    const a = await buildSender(ctx, { mailer, clock, instanceId: 'a', hooks });
    const b = await buildSender(ctx, { mailer, clock, instanceId: 'b', hooks });
    await Promise.all([a.sender.runOnce(), b.sender.runOnce()]);

    expect(mailer.calls).toHaveLength(10);
    expect(new Set(mailer.calls.map((c) => c.idempotencyKey)).size).toBe(10);
    expect(await ctx.models.Outbox.countDocuments({ status: 'sent' })).toBe(10);
    expect(await ctx.models.Outbox.countDocuments({ status: 'processing' })).toBe(0);
  });

  it('NTF-03b a sender that outlived its lease cannot overwrite the sender that took over', async () => {
    await http.ok(http.ownerBook('RET', 'STY', `${DAYS[0]}T10:00`, { notifyClient: false }));
    let release;
    let reached;
    const arrived = new Promise((resolve) => (reached = resolve));
    const held = new Promise((resolve) => (release = resolve));
    // A has its own mailer and a different id, so a stray settle by A would show
    const mailerA = { send: async () => ({ id: 'em_from_a' }) };
    const a = await buildSender(ctx, { mailer: mailerA, clock, instanceId: 'a', hooks: { afterSend: async () => (reached(), held) } });
    const b = await buildSender(ctx, { mailer, clock, instanceId: 'b' });

    const runA = a.sender.runOnce();
    await Promise.race([arrived, runA]); // a failure before afterSend fails fast
    clock.advance(121_000);
    expect(await b.sender.runOnce()).toEqual({ processed: 1 });
    const afterB = await ctx.models.Outbox.findOne({}).lean();
    expect(afterB).toMatchObject({ status: 'sent', leaseOwner: null, attempts: 2, providerMessageId: 'em_1' });

    clock.advance(5_000); // A's sentAt would differ from B's
    release();
    await runA;
    const final = await ctx.models.Outbox.findOne({}).lean();
    expect(final).toMatchObject({ status: 'sent', leaseOwner: null, attempts: 2, providerMessageId: 'em_1' });
    expect(final.sentAt).toEqual(afterB.sentAt);
    expect(a.logs.text()).toContain('outbox settle matched nothing');
  });

  it('NTF-03c a late settle by the old owner does not touch a row the new owner still holds', async () => {
    await http.ok(http.ownerBook('RET', 'STY', `${DAYS[0]}T10:00`, { notifyClient: false }));
    const gates = () => {
      let release;
      let reached;
      return { arrived: new Promise((resolve) => (reached = resolve)), held: new Promise((resolve) => (release = resolve)), reached: () => reached(), release: () => release() };
    };
    const ga = gates();
    const gb = gates();
    const a = await buildSender(ctx, { mailer: { send: async () => ({ id: 'em_from_a' }) }, clock, instanceId: 'a', hooks: { afterSend: async () => (ga.reached(), ga.held) } });
    const b = await buildSender(ctx, { mailer, clock, instanceId: 'b', hooks: { afterSend: async () => (gb.reached(), gb.held) } });

    const runA = a.sender.runOnce();
    await Promise.race([ga.arrived, runA]);
    clock.advance(121_000);
    const runB = b.sender.runOnce();
    await Promise.race([gb.arrived, runB]);
    const held = await ctx.models.Outbox.findOne({}).lean();
    expect(held.status).toBe('processing');

    ga.release();
    await runA;
    expect(await ctx.models.Outbox.findOne({}).lean()).toMatchObject({ status: 'processing', leaseOwner: held.leaseOwner });
    expect(a.logs.text()).toContain('outbox settle matched nothing');

    gb.release();
    await runB;
    expect(await ctx.models.Outbox.findOne({}).lean()).toMatchObject({ status: 'sent', leaseOwner: null, providerMessageId: 'em_1' });
  });
});

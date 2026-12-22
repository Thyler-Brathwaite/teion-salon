import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startDb } from '../support/db.js';
import { createBarrier } from '../support/barrier.js';
import { startTwoApps } from '../support/twoApps.js';
import { T0 } from '../support/fixtures.js';
import { OWNER } from '../support/buildApp.js';

let ctx;
beforeAll(async () => {
  ctx = await startDb();
});
afterAll(async () => {
  await ctx?.stop();
});

const DAY = 86_400_000;

// Every live appointment that took a place is counted, and the count matches the ids
async function expectPlacesConsistent(windowId) {
  const window = await ctx.models.NewClientWindow.findById(windowId).lean();
  const live = (await ctx.models.Appointment.find({ newClientWindowId: windowId }).lean()).filter((a) => a.status !== 'cancelled');
  const holders = window.clientIds.map(String);
  for (const a of live) expect(holders).toContain(String(a.clientId));
  expect(window.clientCount).toBe(window.clientIds.length);
  return window;
}

describe('new-client window places under concurrency', () => {
  it('a rebook by a place holder racing the cancel of their only other booking keeps the place', async () => {
    const env = await startTwoApps(ctx);
    const w1 = await ctx.models.NewClientWindow.create({ opensAt: new Date(T0.getTime() - DAY), closesAt: new Date(T0.getTime() + 7 * DAY), maxClients: 20, active: true });
    const a = await env.customerBook(0, 'NEW', 'STY', '2026-11-04T10:00');
    expect(a.status, JSON.stringify(a.body)).toBe(201);

    // B has written the client doc and seen C-NEW already holding the place;
    // the cancel has read A. Both wait here, then both go on.
    const barrier = createBarrier(2);
    env.hooks[0].beforeClaimInsert = () => barrier.wait();
    env.hooks[1].beforeStateWrite = () => barrier.wait();
    const [b, cancel] = await Promise.all([env.customerBook(0, 'NEW', 'STY', '2026-11-20T10:00'), env.customerCancel(1, 'NEW', a.body.id)]);

    expect(b.status, JSON.stringify(b.body)).toBe(201);
    // The cancel either waits out the booking (200) or runs out of retries (503); never a lost place
    expect([200, 503], JSON.stringify(cancel.body)).toContain(cancel.status);
    const window = await expectPlacesConsistent(w1._id);
    expect(window.clientIds.map(String)).toEqual([String(env.fx.clients.NEW._id)]);
    expect(window.clientCount).toBe(1);
  });
});

describe('new-client window overlap under concurrency', () => {
  // Both creates pass the overlap read before either writes. Without
  // serialization both commit, two windows overlap and the 20-client cap can
  // be spread across them.
  it('NCW-09b two overlapping windows created at once: one 201, the other 400; one window stored', async () => {
    const env = await startTwoApps(ctx);
    const barrier = createBarrier(2);
    for (const h of env.hooks) h.afterWindowOverlapCheck = () => barrier.wait();
    const body = (offsetDays) => ({
      opensAt: new Date(T0.getTime() + offsetDays * DAY).toISOString(),
      closesAt: new Date(T0.getTime() + (offsetDays + 7) * DAY).toISOString(),
      maxClients: 20,
      active: true,
    });
    const [a, b] = await Promise.all([env.post(0, '/admin/new-client-windows', OWNER, body(1)), env.post(1, '/admin/new-client-windows', OWNER, body(3))]);

    expect([a.status, b.status].sort(), JSON.stringify([a.body, b.body])).toEqual([201, 400]);
    const loser = a.status === 400 ? a : b;
    expect(loser.body.error.code).toBe('VALIDATION_FAILED');
    expect(await ctx.models.NewClientWindow.countDocuments()).toBe(1);
    expect(await ctx.models.AuditLog.countDocuments({ action: 'window.create' })).toBe(1);
  });
});

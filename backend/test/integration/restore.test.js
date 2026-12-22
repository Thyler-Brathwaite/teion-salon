// OPS-REST-01..04 (Phase 7): a snapshot brings back people who deleted their account after it was taken. Clerk
// knows who is really gone, so a restore is followed by erasing them again, the way the webhook does.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { createFixedClock } from '../../src/lib/clock.js';
import { createRestoreService } from '../../src/domain/restoreService.js';
import { createClientRepo } from '../../src/repositories/clientRepo.js';
import { buildBookingApp, OWNER } from '../support/buildApp.js';
import { startDb } from '../support/db.js';
import { seedFixtures, clerkIdOf } from '../support/seed.js';
import { T0 } from '../support/fixtures.js';

const ALL = ['RET', 'RET2', 'NEW', 'NEW2', 'PEN', 'REJ', 'SUS']; // everyone seeded with a Clerk account
let ctx;
let fx;
let env;
let restore;

beforeAll(async () => {
  ctx = await startDb();
});
afterAll(async () => {
  await ctx?.stop();
});
beforeEach(async () => {
  await ctx.reset();
  fx = await seedFixtures(ctx.models);
  env = await buildBookingApp(ctx, { clock: createFixedClock(T0) });
  restore = createRestoreService({ repos: { clients: createClientRepo(ctx.models, ctx.connection) }, directory: env.directory, clients: env.clients, ownerConfig: env.ownerConfig });
});

const inClerk = (...names) => {
  env.directory.existing = new Set(names.map(clerkIdOf));
};
const stored = (name) => ctx.models.Client.findById(fx.clients[name]._id).lean();
const erasedCount = () => ctx.models.Client.countDocuments({ firstName: 'Deleted' });

describe('after a restore', () => {
  it('OPS-REST-01: without apply it only counts who is gone', async () => {
    inClerk(...ALL.filter((n) => n !== 'RET'));
    expect(await restore.reapplyErasures()).toEqual({ checked: 7, missing: 1, erased: 0, refused: false });
    expect(await erasedCount()).toBe(0);
  });

  it('OPS-REST-02: with apply, the person who is gone is erased and their booking cancelled; nobody else is touched', async () => {
    const booked = await request(env.app)
      .post('/api/v1/me/appointments')
      .set('x-test-user', clerkIdOf('RET'))
      .set('Idempotency-Key', randomUUID())
      .send({ serviceId: String(fx.services.STY._id), startAt: '2026-11-04T14:00:00.000Z' });
    expect(booked.status, JSON.stringify(booked.body)).toBe(201);
    await ctx.models.Client.updateOne({ _id: fx.clients.RET._id }, { ownerNotes: 'private' });
    inClerk(...ALL.filter((n) => n !== 'RET'));

    expect(await restore.reapplyErasures({ apply: true })).toEqual({ checked: 7, missing: 1, erased: 1, refused: false });
    expect(await stored('RET')).toMatchObject({ firstName: 'Deleted', lastName: 'client', email: null, phone: null, ownerNotes: '', clerkUserId: null });
    expect((await ctx.models.Appointment.findById(booked.body.id).lean()).status).toBe('cancelled');
    expect(await erasedCount()).toBe(1);
    // a walk-in has no Clerk account, so nothing says they are gone
    expect((await stored('WALK')).firstName).toBe('WALK');

    expect(await restore.reapplyErasures({ apply: true })).toEqual({ checked: 6, missing: 0, erased: 0, refused: false });
  });

  it("OPS-REST-03: when many look gone it refuses: that is the wrong Clerk account, not people leaving", async () => {
    inClerk('RET', 'RET2', 'NEW'); // 4 of 7 missing
    expect(await restore.reapplyErasures({ apply: true })).toEqual({ checked: 7, missing: 4, erased: 0, refused: true });
    expect(await erasedCount()).toBe(0);
    expect(await restore.reapplyErasures({ apply: true, allowMany: true })).toEqual({ checked: 7, missing: 4, erased: 4, refused: false });
  });

  it('OPS-REST-03b: a small salon is protected too: everyone missing is refused however few they are', async () => {
    for (const name of ALL.slice(2)) await ctx.models.Client.deleteOne({ _id: fx.clients[name]._id });
    inClerk();
    expect(await restore.reapplyErasures({ apply: true })).toEqual({ checked: 2, missing: 2, erased: 0, refused: true });
  });

  // Final review, Important 1: until the lost bookings are back in, their times look free
  it('OPS-REST-06: pausing stops online booking for every day, and reminders, while the owner can still book', async () => {
    const before = await env.ownerConfig.getSettings();
    expect(await restore.pauseBookings()).toEqual({ minNoticeMinutes: before.minNoticeMinutes, remindersEnabled: before.remindersEnabled });
    expect((await env.ownerConfig.getSettings()).remindersEnabled).toBe(false);

    const startAt = '2027-01-27T14:00:00.000Z'; // Wed, near the end of the 3 months
    const book = (as, path, body) => request(env.app).post(`/api/v1${path}`).set('x-test-user', as).set('Idempotency-Key', randomUUID()).send(body);
    const online = await book(clerkIdOf('RET'), '/me/appointments', { serviceId: String(fx.services.STY._id), startAt });
    expect([online.status, online.body.error?.code]).toEqual([422, 'INSUFFICIENT_NOTICE']);
    const byTeion = await book(OWNER, '/admin/appointments', {
      clientId: String(fx.clients.RET._id),
      serviceId: String(fx.services.STY._id),
      startAt,
      notifyClient: false,
      overrides: [{ rule: 'INSUFFICIENT_NOTICE', reason: 'Put back after a restore' }],
    });
    expect(byTeion.status, JSON.stringify(byTeion.body)).toBe(201);

    // run twice, it has nothing to remember: the first run's answer is the one to put back
    expect(await restore.pauseBookings()).toBeNull();
  });

  it('OPS-REST-04: if Clerk fails, nobody is erased', async () => {
    inClerk();
    env.directory.fail = true;
    await expect(restore.reapplyErasures({ apply: true, allowMany: true })).rejects.toThrow('clerk directory unavailable');
    expect(await erasedCount()).toBe(0);
  });
});

// The script itself: a mistyped address must not read as "nothing to do" (final review)
describe('npm run restore:check', () => {
  const run = (uri, ...args) =>
    new Promise((resolve) => {
      const child = spawn(process.execPath, ['scripts/after-restore.js', ...args], {
        env: { ...process.env, MONGODB_URI: uri, CLERK_SECRET_KEY: 'sk_test_unused', SALON_TIMEZONE: 'America/Port_of_Spain', FRONTEND_ORIGIN: 'https://x.test' },
      });
      let text = '';
      for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (text += chunk));
      child.on('exit', (code) => resolve({ code, text }));
    });

  it('OPS-REST-05: a database with no clients, or no name, is an error, and nothing is written to it', async () => {
    const empty = await run(ctx.replSet.getUri('mistyped'));
    expect(empty.code).toBe(1);
    expect(empty.text).toContain('no clients');
    const { databases } = await ctx.connection.db.admin().listDatabases();
    expect(databases.map((d) => d.name)).not.toContain('mistyped');

    // the restored one (only a walk-in here, so Clerk isn't asked)
    for (const name of ALL) await ctx.models.Client.deleteOne({ _id: fx.clients[name]._id });
    const restored = await run(ctx.replSet.getUri('teion'), '--apply', '--pause');
    expect(restored.code, restored.text).toBe(0);
    expect(restored.text).toContain('WRITE THIS DOWN');

    const unnamed = await run(ctx.replSet.getUri('x').replace('/x?', '/?'));
    expect(unnamed.code).toBe(1);
    expect(unnamed.text).toContain('no database name');
  });
});

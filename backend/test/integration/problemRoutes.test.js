// B6c Task 2: routes, email groups, retry by cause, summary (PRB-06..08)
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { startDb } from '../support/db.js';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp, buildSender, OWNER } from '../support/buildApp.js';
import { seedFixtures, clerkIdOf } from '../support/seed.js';
import { createRecorderMailer } from '../support/recorderMailer.js';
import { T0, MINUTE } from '../support/fixtures.js';

let ctx;
let app;
let fx;
let n = 0;

beforeAll(async () => {
  ctx = await startDb();
});
afterAll(async () => {
  await ctx?.stop();
});
beforeEach(async () => {
  await ctx.reset();
  fx = await seedFixtures(ctx.models);
  ({ app } = await buildBookingApp(ctx, { clock: createFixedClock(T0) }));
});

const owner = (method, path) => request(app)[method](`/api/v1/admin${path}`).set('x-test-user', OWNER);
const at = (minutesAgo) => new Date(T0.getTime() - minutesAgo * MINUTE);
const dead = (lastError, minutesAgo) => {
  n += 1;
  return ctx.models.Outbox.create({
    eventType: 'client.approved',
    dedupeKey: `prb:${n}`,
    recipient: { kind: 'client', email: 'someone@example.com' },
    templateData: { clientId: String(fx.clients.RET._id) },
    status: 'dead',
    attempts: 6,
    nextAttemptAt: at(minutesAgo),
    lastError,
    createdAt: at(minutesAgo),
  });
};
const problem = (fingerprint, { lastAgo, seenAgo = null, kind = 'server_error', area = 'POST /api/v1/me/appointments' }) =>
  ctx.models.Problem.create({
    fingerprint,
    kind,
    area,
    errName: 'TypeError',
    errCode: null,
    count: 3,
    people: ['a', 'b'],
    firstSeenAt: at(600),
    lastSeenAt: at(lastAgo),
    seenAt: seenAgo == null ? null : at(seenAgo),
    lastRequestId: 'req-9',
    expireAt: at(-1000),
  });

async function seedMix() {
  await dead('permanent 422', 50);
  await dead('permanent 400', 20);
  await dead('transient 401', 30);
  await dead('render_failed', 40);
  const p1 = await problem('p1', { lastAgo: 5 }); // never seen
  const p2 = await problem('p2', { lastAgo: 60, seenAgo: 10, kind: 'job_failed', area: 'standby-sweep' }); // seen since
  const p3 = await problem('p3', { lastAgo: 2, seenAgo: 30, kind: 'unavailable' }); // came back after Seen
  return { p1, p2, p3 };
}

describe('owner problems routes (PRB-06..08)', () => {
  it('PRB-06 lists email groups by cause and problem rows newest first; unseen counts lines not yet seen', async () => {
    const { p1, p2, p3 } = await seedMix();
    const res = await owner('get', '/problems');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.emailGroups.map((g) => [g.cause, g.count])).toEqual([
      ['address', 2],
      ['key', 1],
      ['build', 1],
    ]);
    const address = res.body.emailGroups[0];
    expect(address.lastAt).toBe(at(20).toISOString());
    expect(address.latest).toHaveLength(2);
    expect(address.latest[0]).toEqual({ id: expect.any(String), eventType: 'client.approved', recipientKind: 'client', lastError: 'permanent 400', attempts: 6, createdAt: at(20).toISOString() });
    expect(JSON.stringify(res.body)).not.toContain('someone@example.com');
    expect(res.body.problems.map((p) => p.id)).toEqual([String(p3._id), String(p1._id), String(p2._id)]);
    expect(res.body.problems[1]).toEqual({
      id: String(p1._id),
      kind: 'server_error',
      area: 'POST /api/v1/me/appointments',
      errName: 'TypeError',
      errCode: null,
      count: 3,
      people: 2,
      firstSeenAt: at(600).toISOString(),
      lastSeenAt: at(5).toISOString(),
      seenAt: null,
      lastRequestId: 'req-9',
    });
    expect(res.body.unseen).toBe(5); // p1, p3 and three email groups
  });

  it('PRB-06b Seen sets seenAt with an audit row; the row stays listed but no longer counts; unknown id is 404', async () => {
    const { p1 } = await seedMix();
    const res = await owner('post', `/problems/${p1._id}/seen`).send({});
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.seenAt).toBe(T0.toISOString());
    const audit = await ctx.models.AuditLog.findOne({ action: 'problem.seen' }).lean();
    expect(audit).toMatchObject({ entityType: 'problem', actor: { type: 'owner' } });
    expect(String(audit.entityId)).toBe(String(p1._id));
    expect((await owner('get', '/problems')).body.unseen).toBe(4);
    expect((await owner('post', '/problems/6720f0c3a1b2c3d4e5f60718/seen').send({})).status).toBe(404);
  });

  it('PRB-07 retry by cause retries every failed email of that cause (each audited), at most 100 a call', async () => {
    await seedMix();
    const res = await owner('post', '/notifications/retry').send({ cause: 'address' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual({ retried: 2, remaining: 0 });
    expect(await ctx.models.Outbox.countDocuments({ status: 'pending', lastError: /^permanent/ })).toBe(2);
    expect(await ctx.models.AuditLog.countDocuments({ action: 'notification.retry' })).toBe(2);
    expect(await ctx.models.Outbox.countDocuments({ status: 'dead' })).toBe(2); // key and build untouched
  });

  it('PRB-07b a big group is retried 100 at a time; an unknown cause is 400', async () => {
    for (let i = 0; i < 101; i += 1) await dead('transient 503', 100 + i);
    const res = await owner('post', '/notifications/retry').send({ cause: 'service_down' });
    expect(res.body).toEqual({ retried: 100, remaining: 1 });
    expect((await owner('post', '/notifications/retry').send({ cause: 'bogus' })).status).toBe(400);
    expect((await owner('post', '/notifications/retry').send({})).status).toBe(400);
  });

  it('PRB-08 owner only and strict; the summary carries problemsUnseen', async () => {
    const { p1 } = await seedMix();
    const customer = clerkIdOf('RET');
    expect((await request(app).get('/api/v1/admin/problems').set('x-test-user', customer)).status).toBe(403);
    expect((await request(app).post(`/api/v1/admin/problems/${p1._id}/seen`).set('x-test-user', customer).send({})).status).toBe(403);
    expect((await request(app).post('/api/v1/admin/notifications/retry').set('x-test-user', customer).send({ cause: 'key' })).status).toBe(403);
    expect((await owner('get', '/problems?x=1')).status).toBe(400);
    expect((await owner('post', `/problems/${p1._id}/seen`).send({ x: 1 })).status).toBe(400);
    expect((await owner('post', '/problems/not-an-id/seen').send({})).status).toBe(400);
    const summary = await owner('get', '/summary');
    expect(summary.body.problemsUnseen).toBe(5);
  });

  it('PRB-08b the email service refusing our key (401/403) is recorded as email_key', async () => {
    const problems = { record: vi.fn() };
    const mailer = createRecorderMailer();
    const { sender } = await buildSender(ctx, { mailer, clock: createFixedClock(T0), problems });
    await ctx.models.Outbox.create({ eventType: 'client.approved', dedupeKey: 'key-1', recipient: { kind: 'client', email: 'c@example.com' }, templateData: { clientId: String(fx.clients.RET._id) }, status: 'pending', nextAttemptAt: at(1) });
    mailer.failNext('transient', 401);
    await sender.runOnce();
    expect(problems.record).toHaveBeenCalledWith({ kind: 'email_key', area: 'email service', errName: 'MailerError', errCode: '401' });
  });
});

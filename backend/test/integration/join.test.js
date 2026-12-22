// Joining with the regulars' link (01 §3.58): approved and Returning at once; it never undoes Teion's decision.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp, OWNER } from '../support/buildApp.js';
import { startDb } from '../support/db.js';
import { seedFixtures, clerkIdOf, U_NONE } from '../support/seed.js';
import { T0 } from '../support/fixtures.js';

const DAY = 86_400_000;
const OFF_MESSAGE = "This link isn't working any more. You can still send your details, and Teion will approve you.";
let ctx;
let env;
let clock;

beforeAll(async () => {
  ctx = await startDb();
});
afterAll(async () => {
  await ctx?.stop();
});
beforeEach(async () => {
  await ctx.reset();
  await seedFixtures(ctx.models);
  clock = createFixedClock(T0);
  env = await buildBookingApp(ctx, { clock });
});

const details = { firstName: 'Nia', lastName: 'Nones', phone: '868-752-3174', notes: 'Hello', consent: true };
const post = (path, user, body) => request(env.app).post(`/api/v1${path}`).set('x-test-user', user).send(body);
const apply = (body, key = randomUUID()) => post('/me/client-application', U_NONE, body).set('Idempotency-Key', key);
const owner = (path) => post(`/admin/regulars-link${path}`, OWNER, {});
const makeLink = async () => (await owner('')).body.link.code;
const join = (user, code) => post('/me/join', user, { code });
const get = (path, user) => request(env.app).get(`/api/v1${path}`).set('x-test-user', user);
const stored = (user) => ctx.models.Client.findOne({ clerkUserId: user }).lean();
const joins = () => ctx.models.AuditLog.find({ action: 'client.join' }).lean();

describe('a new person applies with the link', () => {
  it('JOIN-10: they are approved, Returning and can book at once, with no window and no email', async () => {
    const joinCode = await makeLink();
    const res = await apply({ ...details, joinCode });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.client).toMatchObject({ status: 'approved', tier: 'returning', firstName: 'Nia' });

    const client = await stored(U_NONE);
    expect(client).toMatchObject({ source: 'self_signup', email: 'none@example.com', phone: '+18687523174', joinedByLinkAt: T0, decision: null });
    expect(client.application).toMatchObject({ notes: 'Hello', consentAt: T0, consentVersion: 'consent-2026-10-30' });
    expect((await get('/me', U_NONE)).body.eligibility).toMatchObject({ canBook: true, reason: null });
    expect(await ctx.models.Outbox.countDocuments()).toBe(0);

    const rows = await joins();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ entityType: 'client', entityId: client._id, actor: { type: 'client', clerkUserId: U_NONE }, changes: { status: [null, 'approved'], tier: [null, 'returning'] } });
    expect(await ctx.models.AuditLog.countDocuments({ action: 'client.apply' })).toBe(0);
  });

  it.each([
    ['turned off', async () => void (await owner('/off'))],
    ['run out', async () => clock.set(new Date(T0.getTime() + 30 * DAY))],
    ['replaced', async () => void (await owner(''))],
    ['wrong', async () => '0'.repeat(32)],
  ])('JOIN-11: a link that is %s saves nothing and says so; the same form without it is an ordinary application', async (_, spoil) => {
    const code = await makeLink();
    const joinCode = (await spoil()) ?? code;
    const res = await apply({ ...details, joinCode });
    expect(res.status).toBe(422);
    expect(res.body.error).toMatchObject({ code: 'JOIN_LINK_OFF', message: OFF_MESSAGE });
    expect(await stored(U_NONE)).toBeNull();

    const ordinary = await apply(details);
    expect(ordinary.status).toBe(201);
    expect(ordinary.body.client).toMatchObject({ status: 'pending', tier: 'new' });
    expect((await stored(U_NONE)).joinedByLinkAt).toBeNull();
    expect(await ctx.models.Outbox.countDocuments({ eventType: 'client.application_received' })).toBe(1);
  });

  it('JOIN-12: a retry with the same key replays the answer and adds no second client', async () => {
    const joinCode = await makeLink();
    const key = randomUUID();
    const first = await apply({ ...details, joinCode }, key);
    const again = await apply({ ...details, joinCode }, key);
    expect(again.status).toBe(201);
    expect(again.body).toEqual(first.body);
    expect(await ctx.models.Client.countDocuments({ clerkUserId: U_NONE })).toBe(1);
    expect(await joins()).toHaveLength(1);
  });
});

describe('someone who already has a record uses the link', () => {
  it.each([
    ['PEN', 'waiting for approval', { status: ['pending', 'approved'], tier: ['new', 'returning'] }],
    ['NEW', 'approved and New', { tier: ['new', 'returning'] }],
  ])('JOIN-13: %s (%s) is now approved and Returning', async (name, _, changes) => {
    const res = await join(clerkIdOf(name), await makeLink());
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.client).toMatchObject({ status: 'approved', tier: 'returning' });
    expect(await stored(clerkIdOf(name))).toMatchObject({ status: 'approved', tier: 'returning', joinedByLinkAt: T0 });
    expect((await joins()).map((r) => r.changes)).toEqual([changes]);
    expect((await get('/me', clerkIdOf(name))).body.eligibility.canBook).toBe(true);
    expect(await ctx.models.Outbox.countDocuments()).toBe(0);
  });

  it.each([
    ['RET', 'already Returning'],
    ['REJ', 'turned down'],
    ['SUS', 'suspended'],
  ])('JOIN-13: %s (%s) is not changed at all', async (name) => {
    const before = await stored(clerkIdOf(name));
    const res = await join(clerkIdOf(name), await makeLink());
    expect(res.status).toBe(200);
    expect(res.body.client).toMatchObject({ status: before.status, tier: before.tier });
    expect(await stored(clerkIdOf(name))).toEqual(before);
    expect(await joins()).toHaveLength(0);
  });

  it('JOIN-14: using it twice is recorded once; a dead code changes nothing; no record is a 404', async () => {
    const code = await makeLink();
    expect((await join(clerkIdOf('PEN'), code)).status).toBe(200);
    expect((await join(clerkIdOf('PEN'), code)).status).toBe(200);
    expect(await joins()).toHaveLength(1);

    expect((await join(U_NONE, code)).status).toBe(404);
    await owner('/off');
    const dead = await join(clerkIdOf('NEW'), code);
    expect(dead.status).toBe(422);
    expect(dead.body.error.code).toBe('JOIN_LINK_OFF');
    expect(await stored(clerkIdOf('NEW'))).toMatchObject({ tier: 'new', joinedByLinkAt: null });
  });
});

it('JOIN-15: the code is stored and logged nowhere else; only the owner sees the mark', async () => {
  const joinCode = await makeLink();
  await apply({ ...details, joinCode });
  await join(clerkIdOf('PEN'), joinCode);
  const kept = [await ctx.models.AuditLog.find().lean(), await ctx.models.IdempotencyKey.find().lean(), await ctx.models.Client.find().lean()];
  expect(`${JSON.stringify(kept)}${env.logs.text()}`).not.toContain(joinCode);

  const rows = (await get('/admin/clients', OWNER)).body.data;
  const marks = Object.fromEntries(rows.map((c) => [c.firstName, c.joinedByLinkAt]));
  expect(marks).toMatchObject({ Nia: T0.toISOString(), PEN: T0.toISOString(), RET: null });
  expect((await get('/me', U_NONE)).body.client).not.toHaveProperty('joinedByLinkAt');
});

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createFixedClock } from '../../src/lib/clock.js';
import { createMemoryLimiter } from '../../src/lib/rateLimiters.js';
import { buildBookingApp, OWNER } from '../support/buildApp.js';
import { startDb } from '../support/db.js';
import { seedFixtures, clerkIdOf, U_NONE } from '../support/seed.js';
import { T0 } from '../support/fixtures.js';

const API = '/api/v1';
let ctx;
let fx;
let env;

beforeAll(async () => {
  ctx = await startDb();
});
afterAll(async () => {
  await ctx?.stop();
});

async function setup(options = {}) {
  await ctx.reset();
  fx = await seedFixtures(ctx.models);
  const clock = createFixedClock(T0);
  env = await buildBookingApp(ctx, { clock, ...options });
}
beforeEach(() => setup());

const valid = { firstName: 'Nia', lastName: 'Nones', phone: '868-752-3174', notes: 'Hello', consent: true };
const apply = (user, body = valid, key = randomUUID()) =>
  request(env.app).post(`${API}/me/client-application`).set('x-test-user', user).set('Idempotency-Key', key).send(body);
const getMe = (user) => request(env.app).get(`${API}/me`).set('x-test-user', user);
const patch = (user, body) => request(env.app).patch(`${API}/me/profile`).set('x-test-user', user).send(body);

describe('client application', () => {
  it('CLI-01: a signed-in user with no client applies', async () => {
    const res = await apply(U_NONE);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.client).toMatchObject({ status: 'pending', tier: 'new', firstName: 'Nia', phone: '+18687523174' });
    const stored = await ctx.models.Client.findOne({ clerkUserId: U_NONE }).lean();
    expect(stored).toMatchObject({ email: 'none@example.com', phone: '+18687523174', status: 'pending', tier: 'new', source: 'self_signup' });
    expect(stored.application.consentVersion).toBe('consent-2026-10-30');
    const outbox = await ctx.models.Outbox.find({ eventType: 'client.application_received' }).lean();
    expect(outbox).toHaveLength(1);
    expect(outbox[0].recipient.kind).toBe('owner');
    expect(await ctx.models.AuditLog.countDocuments({ action: 'client.apply' })).toBe(1);
  });

  it('replays the same key without a second client', async () => {
    const key = randomUUID();
    const first = await apply(U_NONE, valid, key);
    const second = await apply(U_NONE, valid, key);
    expect(second.status).toBe(201);
    expect(second.body).toEqual(first.body);
    expect(await ctx.models.Client.countDocuments({ clerkUserId: U_NONE })).toBe(1);
  });

  it('CLI-02: applying again with a new key -> 409 APPLICATION_EXISTS', async () => {
    expect((await apply(U_NONE)).status).toBe(201);
    const res = await apply(U_NONE);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('APPLICATION_EXISTS');
  });

  it.each([
    ['missing phone', { firstName: 'A', lastName: 'B', consent: true }, 'phone'],
    ['bad phone', { firstName: 'A', lastName: 'B', phone: '12345', consent: true }, 'phone'],
    ['consent false', { firstName: 'A', lastName: 'B', phone: '7523174', consent: false }, 'consent'],
  ])('CLI-03: %s -> 400', async (_name, body, path) => {
    const res = await apply(U_NONE, body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(res.body.error.details.fields.map((f) => f.path)).toContain(path);
    expect(await ctx.models.Client.countDocuments({ clerkUserId: U_NONE })).toBe(0);
  });

  it('a directory with no email stores email null', async () => {
    await setup({ emails: { [U_NONE]: null } });
    const res = await apply(U_NONE);
    expect(res.status).toBe(201);
    expect((await ctx.models.Client.findOne({ clerkUserId: U_NONE }).lean()).email).toBeNull();
  });

  it('an email already on another client is stored as null, the other client unchanged', async () => {
    await setup({ emails: { [U_NONE]: 'ret@example.com' } });
    const res = await apply(U_NONE);
    expect(res.status).toBe(201);
    expect((await ctx.models.Client.findOne({ clerkUserId: U_NONE }).lean()).email).toBeNull();
    const ret = await ctx.models.Client.findById(fx.clients.RET._id).lean();
    expect(ret.email).toBe('ret@example.com');
    expect(ret.clerkUserId).toBe(clerkIdOf('RET'));
  });

  it('a failing directory -> 503 SERVICE_UNAVAILABLE and nothing stored', async () => {
    env.directory.fail = true;
    const res = await apply(U_NONE);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(await ctx.models.Client.countDocuments({ clerkUserId: U_NONE })).toBe(0);
  });

  it('a rejected client applying again -> 409 APPLICATION_EXISTS, and /me says REJECTED', async () => {
    const res = await apply(clerkIdOf('REJ'));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('APPLICATION_EXISTS');
    const me = await getMe(clerkIdOf('REJ'));
    expect(me.body.eligibility.reason).toBe('REJECTED');
  });

  it('the 4th application attempt in a day -> 429', async () => {
    const clock = createFixedClock(T0);
    await setup({ clock, limiters: { application: createMemoryLimiter({ limit: 3, windowMs: 86_400_000, clock }) } });
    for (let i = 0; i < 3; i += 1) expect((await apply(clerkIdOf('REJ'))).status).toBe(409);
    const res = await apply(clerkIdOf('REJ'));
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
  });
});

describe('profile', () => {
  it.each([{ status: 'approved' }, { tier: 'new' }, { email: 'x@y.z' }])('CLI-14: %j -> 400', async (body) => {
    const res = await patch(clerkIdOf('RET'), body);
    expect(res.status).toBe(400);
    const stored = await ctx.models.Client.findById(fx.clients.RET._id).lean();
    expect(stored.status).toBe('approved');
    expect(stored.email).toBe('ret@example.com');
  });

  it('an empty body -> 400', async () => {
    expect((await patch(clerkIdOf('RET'), {})).status).toBe(400);
  });

  it('updates the phone, normalized, and bumps the version', async () => {
    const res = await patch(clerkIdOf('RET'), { phone: '7523174' });
    expect(res.status).toBe(200);
    expect(res.body.phone).toBe('+18687523174');
    expect(Object.keys(res.body).sort()).toEqual(['application', 'firstName', 'id', 'lastName', 'phone', 'status', 'tier']);
    const stored = await ctx.models.Client.findById(fx.clients.RET._id).lean();
    expect(stored.phone).toBe('+18687523174');
    expect(stored.version).toBe(1);
  });

  it('a user with no client -> 404', async () => {
    expect((await patch(U_NONE, { phone: '7523174' })).status).toBe(404);
  });
});

describe('GET /me', () => {
  it('a user with no client: NO_APPLICATION and the verified email', async () => {
    const res = await getMe(U_NONE);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ user: { email: 'none@example.com' }, client: null, eligibility: { canBook: false, reason: 'NO_APPLICATION' } });
  });

  it('a returning client can book', async () => {
    const res = await getMe(clerkIdOf('RET'));
    expect(res.body.client).toMatchObject({ status: 'approved', tier: 'returning' });
    expect(res.body.user.email).toBe('ret@example.com');
    expect(res.body.eligibility).toMatchObject({ canBook: true, reason: null, upcomingCount: 0, maxUpcoming: 3 });
  });

  it('an approved new client with no window: NEW_CLIENT_WINDOW_CLOSED', async () => {
    const res = await getMe(clerkIdOf('NEW'));
    expect(res.body.eligibility).toMatchObject({ canBook: false, reason: 'NEW_CLIENT_WINDOW_CLOSED', nextWindowOpensAt: null });
  });

  it('a suspended client: SUSPENDED', async () => {
    expect((await getMe(clerkIdOf('SUS'))).body.eligibility.reason).toBe('SUSPENDED');
  });

  it('a directory failure gives email null, not a failed /me', async () => {
    env.directory.fail = true;
    const res = await getMe(U_NONE);
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBeNull();
  });

  it('OWN-01: the owner is told they are the owner (OD-20)', async () => {
    const res = await getMe(OWNER);
    expect(res.status).toBe(200);
    expect(res.body.user.isOwner).toBe(true);
  });

  it('OWN-02: a client is not the owner, and still cannot reach /admin (AUTH-06)', async () => {
    expect((await getMe(clerkIdOf('RET'))).body.user.isOwner).toBe(false);
    const res = await request(env.app).get(`${API}/admin/clients`).set('x-test-user', clerkIdOf('RET'));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('never exposes owner fields', async () => {
    const body = (await getMe(clerkIdOf('RET'))).body;
    const text = JSON.stringify(body);
    expect(text).not.toContain('ownerNotes');
    expect(text).not.toContain('decision');
    expect(Object.keys(body.client).sort()).toEqual(['application', 'firstName', 'id', 'lastName', 'phone', 'status', 'tier']);
  });

  it('a pending client sees when they applied, and nothing else of the application', async () => {
    expect((await apply(U_NONE)).status).toBe(201);
    const body = (await getMe(U_NONE)).body;
    expect(body.client.application).toEqual({ submittedAt: T0.toISOString() });
    expect(JSON.stringify(body)).not.toMatch(/consent|notes/i);
  });

  it('a client with no application record (created by the owner, or seeded) has application null', async () => {
    expect((await getMe(clerkIdOf('RET'))).body.client.application).toBeNull();
  });
});

describe('owner client management', () => {
  // Adding a walk-in takes an Idempotency-Key (B6c, CLI-16); a fresh one per call here
  const owner = (method, path) => {
    const r = request(env.app)[method](`${API}/admin${path}`).set('x-test-user', 'user_owner1');
    return method === 'post' && path === '/clients' ? r.set('Idempotency-Key', randomUUID()) : r;
  };
  const id = (name) => String(fx.clients[name]._id);
  const book = (name, local = '2026-11-04T10:00') =>
    request(env.app)
      .post(`${API}/me/appointments`)
      .set('x-test-user', clerkIdOf(name))
      .set('Idempotency-Key', randomUUID())
      .send({ serviceId: String(fx.services.STY._id), startAt: new Date(`${local}:00-04:00`).toISOString() });
  const count = (model, filter = {}) => ctx.models[model].countDocuments(filter);

  it('CLI-05: approving a pending client -> approved/new, one audit row, one client email row', async () => {
    const res = await owner('post', `/clients/${id('PEN')}/approve`).send({});
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ status: 'approved', tier: 'new', clerkLinked: true });
    expect(await count('AuditLog', { action: 'client.approve', entityId: fx.clients.PEN._id })).toBe(1);
    const rows = await ctx.models.Outbox.find({ eventType: 'client.approved' }).lean();
    expect(rows).toHaveLength(1);
    expect(rows[0].recipient).toMatchObject({ kind: 'client', email: 'pen@example.com' });
  });

  it('owner search finds a client by phone as typed', async () => {
    await ctx.models.Client.updateOne({ _id: fx.clients.RET._id }, { phone: '+18687523174' });
    for (const q of ['7523174', '868-752-3174', '8687523174', '+18687523174']) {
      const res = await owner('get', `/clients?q=${encodeURIComponent(q)}`);
      expect(res.status, q).toBe(200);
      expect(res.body.data.map((c) => c.id), q).toContain(id('RET'));
    }
  });

  it('a merged record answers 404 on detail and on writes', async () => {
    await ctx.models.Client.updateOne({ _id: fx.clients.WALK._id }, { mergedIntoId: fx.clients.RET._id });
    expect((await owner('get', `/clients/${id('WALK')}`)).status).toBe(404);
    expect((await owner('post', `/clients/${id('WALK')}/suspend`).send({})).status).toBe(404);
    expect((await owner('post', `/clients/${id('WALK')}/tier`).send({ tier: 'new' })).status).toBe(404);
    expect((await owner('patch', `/clients/${id('WALK')}`).send({ version: 1, firstName: 'X' })).status).toBe(404);
  });

  it('unknown query parameters on /me and the windows list -> 400', async () => {
    const me = await request(env.app).get(`${API}/me?x=1`).set('x-test-user', clerkIdOf('RET'));
    expect(me.status).toBe(400);
    const windows = await owner('get', '/new-client-windows?x=1');
    expect(windows.status).toBe(400);
    const standby = await request(env.app).get(`${API}/me/standby?x=1`).set('x-test-user', clerkIdOf('RET'));
    expect(standby.status).toBe(400);
  });

  it('CLI-06: rejecting with a reason keeps the reason out of /me', async () => {
    const res = await owner('post', `/clients/${id('PEN')}/reject`).send({ reason: 'No space' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'rejected', decision: { reason: 'No space' } });
    expect(await count('Outbox', { eventType: 'client.rejected' })).toBe(1);
    expect(await count('AuditLog', { action: 'client.reject' })).toBe(1);
    const me = await getMe(clerkIdOf('PEN'));
    expect(me.body.client.status).toBe('rejected');
    expect(JSON.stringify(me.body)).not.toContain('No space');
  });

  it('CLI-07: suspending lists the upcoming appointments and leaves them confirmed; booking is then refused', async () => {
    expect((await book('RET', '2026-11-04T10:00')).status).toBe(201);
    expect((await book('RET', '2026-11-05T10:00')).status).toBe(201);
    const res = await owner('post', `/clients/${id('RET')}/status`).send({ status: 'suspended', reason: 'Too many no-shows' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.status).toBe('suspended');
    expect(res.body.upcomingAppointments).toHaveLength(2);
    expect(res.body.upcomingAppointments[0]).toMatchObject({ status: 'confirmed', client: { id: id('RET') } });
    const refused = await book('RET', '2026-11-06T10:00');
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe('CLIENT_NOT_APPROVED');
    expect(await count('Appointment', { clientId: fx.clients.RET._id, status: 'confirmed' })).toBe(2);
    expect(await count('AuditLog', { action: 'client.suspend' })).toBe(1);
  });

  it('CLI-08: reinstating a suspended client lets them book again', async () => {
    const res = await owner('post', `/clients/${id('SUS')}/status`).send({ status: 'approved', reason: 'Spoke to her' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('approved');
    expect(res.body.upcomingAppointments).toBeUndefined();
    expect((await book('SUS')).status).toBe(201);
  });

  it('CLI-09: approving an already approved client -> 409 INVALID_STATE_TRANSITION', async () => {
    const res = await owner('post', `/clients/${id('RET')}/approve`).send({});
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_STATE_TRANSITION');
    expect(await count('AuditLog')).toBe(0);
  });

  it('CLI-11b: setting a returning client to new is audited and closes their booking window', async () => {
    const res = await owner('post', `/clients/${id('RET')}/tier`).send({ tier: 'new' });
    expect(res.status).toBe(200);
    expect(res.body.tier).toBe('new');
    expect(await count('AuditLog', { action: 'client.tier' })).toBe(1);
    const refused = await book('RET');
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe('NEW_CLIENT_WINDOW_CLOSED');
  });

  it('reopening a rejected client puts them back to pending', async () => {
    const res = await owner('post', `/clients/${id('REJ')}/status`).send({ status: 'pending', reason: 'Asked again' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('pending');
  });

  it('a status the table does not allow -> 409', async () => {
    const res = await owner('post', `/clients/${id('PEN')}/status`).send({ status: 'suspended', reason: 'x' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_STATE_TRANSITION');
  });

  it('PATCH with the current version updates; a stale version -> 409 VERSION_CONFLICT', async () => {
    const first = await owner('patch', `/clients/${id('RET')}`).send({ ownerNotes: 'Prefers mornings', version: 0 });
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(first.body).toMatchObject({ ownerNotes: 'Prefers mornings', version: 1 });
    const audit = await ctx.models.AuditLog.findOne({ action: 'client.update' }).lean();
    expect(audit.changes).toEqual({ fields: ['ownerNotes'] });
    const stale = await owner('patch', `/clients/${id('RET')}`).send({ phone: '7523174', version: 0 });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
    expect((await ctx.models.Client.findById(fx.clients.RET._id).lean()).phone).toBe(fx.clients.RET.phone);
  });

  // 04 §8: free text never carries control characters, wherever it is entered
  it('CLI-15: PATCH ownerNotes refuses control characters like every other note, and an empty string clears it', async () => {
    const bell = await owner('patch', `/clients/${id('RET')}`).send({ ownerNotes: 'Rings\u0007 twice', version: 0 });
    expect(bell.status, JSON.stringify(bell.body)).toBe(400);
    expect(bell.body.error.details.fields[0].path).toBe('ownerNotes');
    expect((await ctx.models.Client.findById(fx.clients.RET._id).lean()).version).toBe(0);

    expect((await owner('patch', `/clients/${id('RET')}`).send({ ownerNotes: 'Prefers mornings', version: 0 })).status).toBe(200);
    const cleared = await owner('patch', `/clients/${id('RET')}`).send({ ownerNotes: '', version: 1 });
    expect(cleared.status, JSON.stringify(cleared.body)).toBe(200);
    expect(cleared.body.ownerNotes).toBe('');
  });

  it.each(['.*', '(a+)+$'])('ADM-06: q=%s is escaped and matches nothing', async (q) => {
    const res = await owner('get', '/clients').query({ q });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    expect(res.body.nextCursor).toBeNull();
  });

  it('q is a case-insensitive prefix on name, phone and email', async () => {
    expect((await owner('get', '/clients').query({ q: 'ret2' })).body.data.map((c) => c.firstName)).toEqual(['RET2']);
    expect((await owner('get', '/clients').query({ q: 'pen@' })).body.data).toHaveLength(1);
    expect((await owner('get', '/clients').query({ q: '+1868555' })).body.data).toHaveLength(8);
    expect((await owner('get', '/clients').query({ status: 'suspended' })).body.data).toHaveLength(1);
    expect((await owner('get', '/clients').query({ tier: 'new', status: 'approved' })).body.data).toHaveLength(2);
  });

  it('pages 33 clients at limit=10 as 10/10/10/3, newest first, with no duplicates', async () => {
    for (let i = 1; i <= 25; i += 1) {
      const res = await owner('post', '/clients').send({ firstName: `Walk${i}`, lastName: 'In', tier: 'returning' });
      expect(res.status).toBe(201);
    }
    const sizes = [];
    const seen = [];
    let cursor;
    do {
      const res = await owner('get', '/clients').query({ limit: 10, ...(cursor ? { cursor } : {}) });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      sizes.push(res.body.data.length);
      seen.push(...res.body.data);
      cursor = res.body.nextCursor;
    } while (cursor);
    expect(sizes).toEqual([10, 10, 10, 3]);
    expect(new Set(seen.map((c) => c.id)).size).toBe(33);
    const times = seen.map((c) => c.createdAt);
    expect(times).toEqual([...times].sort().reverse());
    expect(seen[0].firstName).toBe('Walk25');
  });

  it('a cursor from other filters -> 400', async () => {
    const page = await owner('get', '/clients').query({ limit: 2 });
    const res = await owner('get', '/clients').query({ limit: 2, status: 'approved', cursor: page.body.nextCursor });
    expect(res.status).toBe(400);
  });

  it('a walk-in is approved, not linked to Clerk, and audited', async () => {
    const res = await owner('post', '/clients').send({ firstName: 'Wanda', lastName: 'Walker', phone: '7521111', tier: 'new', ownerNotes: 'Cash only' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({ status: 'approved', tier: 'new', clerkLinked: false, source: 'admin_created', phone: '+18687521111', ownerNotes: 'Cash only', email: null });
    expect(await count('AuditLog', { action: 'client.create' })).toBe(1);
  });

  it('a walk-in with unknown fields -> 400', async () => {
    const res = await owner('post', '/clients').send({ firstName: 'A', lastName: 'B', tier: 'new', status: 'approved' });
    expect(res.status).toBe(400);
  });

  it('detail shows possible matches by phone or email, never itself', async () => {
    const walk = await owner('post', '/clients').send({ firstName: 'Dup', lastName: 'Licate', phone: fx.clients.RET.phone, tier: 'new' });
    const res = await owner('get', `/clients/${walk.body.id}`);
    expect(res.status).toBe(200);
    expect(res.body.client.id).toBe(walk.body.id);
    expect(res.body.possibleMatches.map((c) => c.id)).toEqual([id('RET')]);
    expect((await owner('get', `/clients/${'0'.repeat(24)}`)).status).toBe(404);
  });

  it('PATCH to the email of another client -> 400 VALIDATION_FAILED, nothing changed or audited', async () => {
    const res = await owner('patch', `/clients/${id('RET')}`).send({ email: 'ret2@example.com', version: 0 });
    expect(res.status, JSON.stringify(res.body)).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(res.body.error.details.fields.map((f) => f.path)).toContain('email');
    const stored = await ctx.models.Client.findById(fx.clients.RET._id).lean();
    expect(stored).toMatchObject({ email: 'ret@example.com', version: 0 });
    expect(await count('AuditLog')).toBe(0);
  });

  it('a walk-in with an email already on another client -> 201 with email null, the other unchanged', async () => {
    const res = await owner('post', '/clients').send({ firstName: 'Em', lastName: 'Ail', email: 'ret@example.com', tier: 'new' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.email).toBeNull();
    const stored = await ctx.models.Client.findById(res.body.id).lean();
    expect(stored.email).toBeNull();
    expect(await ctx.models.Client.findById(fx.clients.RET._id).lean()).toMatchObject({ email: 'ret@example.com', version: 0 });
  });

  it('a customer (not the owner) gets 403 on the list', async () => {
    const res = await request(env.app).get(`${API}/admin/clients`).set('x-test-user', clerkIdOf('RET'));
    expect(res.status).toBe(403);
  });
});

describe('linking a walk-in record (OD-2)', () => {
  // Adding a walk-in takes an Idempotency-Key (B6c, CLI-16); a fresh one per call here
  const owner = (method, path) => {
    const r = request(env.app)[method](`${API}/admin${path}`).set('x-test-user', 'user_owner1');
    return method === 'post' && path === '/clients' ? r.set('Idempotency-Key', randomUUID()) : r;
  };
  const link = (targetId, fromClientId) => owner('post', `/clients/${targetId}/link`).send({ fromClientId: String(fromClientId) });

  it('CLI-10c: links a walk-in to the applicant, moving history, email and tier', async () => {
    const walkId = fx.clients.WALK._id;
    await ctx.models.Client.updateOne({ _id: walkId }, { email: 'walk@example.com', phone: '+18687523174', ownerNotes: 'Likes silk press' });
    const past = new Date('2026-09-01T14:00:00Z');
    const appt = await ctx.models.Appointment.create({
      clientId: walkId,
      service: { serviceId: fx.services.STY._id, name: 'Service STY', durationMinutes: 60, bufferAfterMinutes: 15, priceCents: 10000, currency: 'TTD', serviceVersion: 1 },
      startAt: past,
      endAt: new Date(past.getTime() + 3_600_000),
      blockEndAt: new Date(past.getTime() + 4_500_000),
      salonDate: '2026-09-01',
      timezone: 'America/Port_of_Spain',
      status: 'completed',
      source: 'admin',
      createdAt: past,
      updatedAt: past,
    });

    env.directory.emails[U_NONE] = 'walk@example.com';
    const applied = await apply(U_NONE, { ...valid, phone: '868-752-3174' });
    expect(applied.status, JSON.stringify(applied.body)).toBe(201);
    const newId = applied.body.client.id;
    expect((await ctx.models.Client.findById(newId).lean()).email).toBeNull();
    expect(await ctx.models.Client.findById(walkId).lean()).toMatchObject({ email: 'walk@example.com', mergedIntoId: null });

    const detail = await owner('get', `/clients/${newId}`);
    expect(detail.body.possibleMatches.map((c) => c.id)).toContain(String(walkId));
    expect((await owner('patch', `/clients/${newId}`).send({ ownerNotes: 'Booked by phone', version: detail.body.client.version })).status).toBe(200);

    const res = await link(newId, walkId);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ id: newId, tier: 'returning', email: 'walk@example.com' });
    expect((await ctx.models.Appointment.findById(appt._id).lean()).clientId.toString()).toBe(newId);
    const source = await ctx.models.Client.findById(walkId).lean();
    expect(String(source.mergedIntoId)).toBe(newId);
    expect(source.email).toBeNull();
    const target = await ctx.models.Client.findById(newId).lean();
    expect(target.ownerNotes).toContain('Booked by phone');
    expect(target.ownerNotes).toContain('Likes silk press');
    expect(await ctx.models.AuditLog.countDocuments({ action: 'client.link' })).toBe(1);
    // The merged note follows the same rules as a typed one, so it can be saved back as it is
    const saved = await owner('patch', `/clients/${newId}`).send({ ownerNotes: res.body.ownerNotes, version: res.body.version });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);

    const booked = await request(env.app)
      .post(`${API}/admin/appointments`)
      .set('x-test-user', 'user_owner1')
      .set('Idempotency-Key', randomUUID())
      .send({ clientId: String(walkId), serviceId: String(fx.services.STY._id), startAt: '2026-11-04T14:00:00.000Z', notifyClient: true });
    expect(booked.status, JSON.stringify(booked.body)).toBe(404);
  });

  it('moves the new-client window place and standby entries to the target', async () => {
    const walkId = fx.clients.WALK._id;
    const applied = await apply(U_NONE);
    const newId = applied.body.client.id;
    const other = fx.clients.RET._id;
    const window = await ctx.models.NewClientWindow.create({ opensAt: new Date('2026-10-01T00:00:00Z'), closesAt: new Date('2026-12-01T00:00:00Z'), maxClients: 20, active: true, clientIds: [walkId, other], clientCount: 2 });
    const entry = await ctx.models.StandbyEntry.create({ clientId: walkId, serviceId: fx.services.STY._id, preferredDate: '2026-12-01', removeAt: new Date('2026-11-29T04:00:00Z'), status: 'waiting', addedBy: 'owner' });
    const linked = await link(newId, walkId);
    expect(linked.status, JSON.stringify(linked.body)).toBe(200);
    const after = await ctx.models.NewClientWindow.findById(window._id).lean();
    expect(after.clientIds.map(String).sort()).toEqual([String(other), newId].sort());
    expect(after.clientCount).toBe(2);
    expect(String((await ctx.models.StandbyEntry.findById(entry._id).lean()).clientId)).toBe(newId);
  });

  it('a walk-in and the target waiting for the same service and date: link -> 200, duplicate removed', async () => {
    const walkId = fx.clients.WALK._id;
    const applied = await apply(U_NONE);
    const newId = applied.body.client.id;
    const base = { serviceId: fx.services.STY._id, preferredDate: '2026-12-01', removeAt: new Date('2026-11-29T04:00:00Z'), status: 'waiting', addedBy: 'owner' };
    const dup = await ctx.models.StandbyEntry.create({ ...base, clientId: walkId });
    const mine = await ctx.models.StandbyEntry.create({ ...base, clientId: newId });
    const other = await ctx.models.StandbyEntry.create({ ...base, clientId: walkId, preferredDate: '2026-12-02' });
    const linked = await link(newId, walkId);
    expect(linked.status, JSON.stringify(linked.body)).toBe(200);
    const waiting = await ctx.models.StandbyEntry.find({ clientId: newId, status: 'waiting' }).lean();
    expect(waiting.map((e) => String(e._id)).sort()).toEqual([String(mine._id), String(other._id)].sort());
    expect((await ctx.models.StandbyEntry.findById(dup._id).lean()).status).toBe('removed');
  });

  it('CLI-10b: a source that is already linked -> 409', async () => {
    const applied = await apply(U_NONE);
    const res = await link(applied.body.client.id, fx.clients.RET._id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_STATE_TRANSITION');
  });

  it('a target that is not linked -> 409', async () => {
    const other = await owner('post', '/clients').send({ firstName: 'Other', lastName: 'Walk', tier: 'new' });
    const res = await link(fx.clients.WALK._id, other.body.id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_STATE_TRANSITION');
  });

  it('a missing client -> 404', async () => {
    const res = await link(fx.clients.RET._id, '665f1f77bcf86cd799439011');
    expect(res.status).toBe(404);
  });
});

describe('CLI-16 adding a walk-in takes an Idempotency-Key (B6c, F7B-Q)', () => {
  const post = (body, key) => {
    const r = request(env.app).post(`${API}/admin/clients`).set('x-test-user', 'user_owner1');
    return (key ? r.set('Idempotency-Key', key) : r).send(body);
  };
  const body = { firstName: 'Kay', lastName: 'Walker', phone: '7523333', email: 'kay@example.com', tier: 'new' };

  it('the same key and body replays the 201 with the same client; only one client is created', async () => {
    const key = randomUUID();
    const first = await post(body, key);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const again = await post(body, key);
    expect(again.status).toBe(201);
    expect(again.body).toEqual(first.body);
    expect(await ctx.models.Client.countDocuments({ lastName: 'Walker', firstName: 'Kay' })).toBe(1);
  });

  it('the same key with a different body -> 422 IDEMPOTENCY_KEY_REUSED; no key -> 400', async () => {
    const key = randomUUID();
    expect((await post(body, key)).status).toBe(201);
    const reused = await post({ ...body, firstName: 'Kai' }, key);
    expect(reused.status).toBe(422);
    expect(reused.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    const none = await post({ ...body, phone: '7524444' });
    expect(none.status).toBe(400);
    expect(none.body.error.details.fields[0].path).toBe('Idempotency-Key');
  });
});

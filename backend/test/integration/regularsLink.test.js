// The regulars' link (01 §3.58): Teion makes, replaces, turns on and off one link; anyone may ask if a code works.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp, OWNER } from '../support/buildApp.js';
import { startDb } from '../support/db.js';
import { seedFixtures, clerkIdOf } from '../support/seed.js';
import { T0 } from '../support/fixtures.js';

const DAY = 86_400_000;
const LINK = '/admin/regulars-link';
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

const call = (method, path, body, user = OWNER) => {
  const req = request(env.app)[method](`/api/v1${path}`);
  if (user) req.set('x-test-user', user);
  return body === undefined ? req : req.send(body);
};
const make = async () => (await call('post', LINK, {})).body.link;
const check = (code) => call('post', '/regulars-link/check', { code }, null);
const works = async (code) => {
  const res = await check(code);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  expect(Object.keys(res.body)).toEqual(['works']);
  return res.body.works;
};
const inDays = (n) => new Date(T0.getTime() + n * DAY).toISOString();

describe("the regulars' link", () => {
  it('JOIN-01: there is no link until Teion makes one; it is then on for 30 days', async () => {
    const before = await call('get', LINK);
    expect(before.status).toBe(200);
    expect(before.body).toEqual({ link: null });

    const made = await call('post', LINK, {});
    expect(made.status, JSON.stringify(made.body)).toBe(200);
    expect(made.body.link).toEqual({ code: expect.stringMatching(/^[0-9a-f]{32}$/), works: true, expiresAt: inDays(30) });
    expect((await call('get', LINK)).body).toEqual(made.body);
  });

  it('JOIN-02: a new link stops the old one for good', async () => {
    const first = await make();
    expect(await works(first.code)).toBe(true);
    const second = await make();
    expect(second.code).not.toBe(first.code);
    expect(await works(first.code)).toBe(false);
    expect(await works(second.code)).toBe(true);
  });

  it('JOIN-03: a wrong, cut short or padded code does not work, and is never an error', async () => {
    expect(await works('0'.repeat(32))).toBe(false); // no link at all yet
    const { code } = await make();
    for (const bad of ['0'.repeat(32), code.slice(0, -1), `${code}.`, '']) expect(await works(bad), bad).toBe(false);
    expect((await call('post', '/regulars-link/check', {}, null)).status).toBe(400);
  });

  it('JOIN-04: it works until the 30 days are up, and not at that moment', async () => {
    const { code } = await make();
    clock.set(new Date(T0.getTime() + 30 * DAY - 1));
    expect(await works(code)).toBe(true);
    clock.set(new Date(T0.getTime() + 30 * DAY));
    expect(await works(code)).toBe(false);
    expect((await call('get', LINK)).body.link).toEqual({ code, works: false, expiresAt: inDays(30) });
  });

  it('JOIN-05: off stops it at once; on brings the same link back for 30 days; off twice is recorded once', async () => {
    expect((await call('post', `${LINK}/on`, {})).status).toBe(404);
    expect((await call('post', `${LINK}/off`, {})).status).toBe(404);
    const { code } = await make();

    const off = await call('post', `${LINK}/off`, {});
    expect(off.status).toBe(200);
    expect(off.body.link).toMatchObject({ code, works: false });
    expect(await works(code)).toBe(false);
    expect((await call('post', `${LINK}/off`, {})).body).toEqual(off.body);
    expect(await ctx.models.AuditLog.countDocuments({ action: 'regulars_link.off' })).toBe(1);

    clock.set(new Date(T0.getTime() + DAY));
    const on = await call('post', `${LINK}/on`, {});
    expect(on.body.link).toEqual({ code, works: true, expiresAt: inDays(31) });
    expect(await works(code)).toBe(true);
  });

  it.each([
    ['a client', () => clerkIdOf('RET'), 403],
    ['someone signed out', () => null, 401],
  ])('JOIN-06: %s cannot read or change the link', async (_, user, status) => {
    await make();
    expect((await call('get', LINK, undefined, user())).status).toBe(status);
    for (const path of [LINK, `${LINK}/on`, `${LINK}/off`]) expect((await call('post', path, {}, user())).status, path).toBe(status);
  });

  it('JOIN-07: the code is never in Activity, the logs or the public salon facts', async () => {
    const first = await make();
    await call('post', `${LINK}/off`, {});
    await call('post', `${LINK}/on`, {});
    const second = await make();
    await check(second.code);
    const rows = await ctx.models.AuditLog.find().sort({ _id: 1 }).lean();
    expect(rows.map((r) => r.action)).toEqual(['regulars_link.make', 'regulars_link.off', 'regulars_link.on', 'regulars_link.replace']);
    const activity = await call('get', '/admin/audit?entityType=regulars_link');
    expect(activity.body.data).toHaveLength(4);
    const salon = await call('get', '/salon', undefined, null);
    const seen = [JSON.stringify(rows), JSON.stringify(activity.body), JSON.stringify(salon.body), env.logs.text()].join('\n');
    expect(env.logs.text()).toContain('/api/v1/regulars-link/check');
    for (const { code } of [first, second]) expect(seen).not.toContain(code);
  });
});

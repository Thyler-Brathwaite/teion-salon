import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import { startDb } from '../support/db.js';
import { createBarrier } from '../support/barrier.js';
import { startTwoApps } from '../support/twoApps.js';
import { signClerkEvent } from '../support/webhooks.js';
import { validEnv } from '../support/env.js';
import { OWNER } from '../support/buildApp.js';
import { U_NONE, clerkIdOf } from '../support/seed.js';
import { T0, tt } from '../support/fixtures.js';

let ctx;
beforeAll(async () => {
  ctx = await startDb();
});
afterAll(async () => {
  await ctx?.stop();
});

const DAY = 86_400_000;
const codes = (responses) => responses.map((r) => (r.status < 300 ? r.status : `${r.status} ${r.body.error?.code}`)).sort();

// Both instances wait at the hook until the other arrives, so the two
// operations really overlap; if one never arrives the barrier times out.
function overlap(env, hook) {
  const barrier = createBarrier(2);
  env.hooks[0][hook] = () => barrier.wait();
  env.hooks[1][hook] = () => barrier.wait();
  return barrier;
}

// W1 open now with 19 of 20 places taken by other (fake) clients
async function windowAt19(models) {
  const clientIds = Array.from({ length: 19 }, () => new mongoose.Types.ObjectId());
  return models.NewClientWindow.create({
    opensAt: new Date(T0.getTime() - DAY),
    closesAt: new Date(T0.getTime() + 7 * DAY),
    maxClients: 20,
    clientIds,
    clientCount: 19,
    active: true,
  });
}

async function waitingEntry(fx, name, preferredDate) {
  return ctx.models.StandbyEntry.create({
    clientId: fx.clients[name]._id,
    serviceId: fx.services.STY._id,
    serviceName: 'Service STY',
    preferredDate,
    removeAt: new Date(tt(`${preferredDate}T00:00`).getTime() - 48 * 3_600_000),
    status: 'waiting',
    addedBy: 'client',
  });
}

const application = { firstName: 'Nora', lastName: 'None', phone: '+18685550199', consent: true };

describe('clients and customer API under concurrency (B4)', () => {
  it('CLI-02b U-NONE applies on both instances with different keys → one 201, one 409 APPLICATION_EXISTS; one client', async () => {
    const env = await startTwoApps(ctx);
    const barrier = overlap(env, 'beforeApplicationInsert');
    const both = await Promise.all([env.post(0, '/me/client-application', U_NONE, application), env.post(1, '/me/client-application', U_NONE, application)]);

    expect(barrier.arrived).toBeGreaterThanOrEqual(2);
    expect(codes(both), JSON.stringify(both.map((r) => r.body))).toEqual([201, '409 APPLICATION_EXISTS']);
    expect(await ctx.models.Client.countDocuments({ clerkUserId: U_NONE })).toBe(1);
    expect(await ctx.models.AuditLog.countDocuments({ action: 'client.apply' })).toBe(1);
  });

  it('CLI-09b approve and reject C-PEN in parallel → one 200, one 409; one decision audit row', async () => {
    const env = await startTwoApps(ctx);
    const id = String(env.fx.clients.PEN._id);
    const barrier = overlap(env, 'beforeClientStatusWrite');
    const both = await Promise.all([env.post(0, `/admin/clients/${id}/approve`, OWNER, {}, null), env.post(1, `/admin/clients/${id}/reject`, OWNER, { reason: 'Not this time' }, null)]);

    expect(barrier.arrived).toBeGreaterThanOrEqual(2);
    expect(both.map((r) => r.status).sort(), JSON.stringify(both.map((r) => r.body))).toEqual([200, 409]);
    const audits = await ctx.models.AuditLog.find({ action: mongoose.trusted({ $in: ['client.approve', 'client.reject'] }) }).lean();
    expect(audits).toHaveLength(1);
    const winner = both.find((r) => r.status === 200) === both[0] ? 'approved' : 'rejected';
    expect((await ctx.models.Client.findById(id).lean()).status).toBe(winner);
    expect(audits[0].action).toBe(winner === 'approved' ? 'client.approve' : 'client.reject');
  });

  // The regulars' link (01 §3.58)
  const makeLink = async (env) => (await env.post(0, '/admin/regulars-link', OWNER, {}, null)).body.link.code;

  it('JOIN-16 U-NONE joins with the link on both instances with different keys → one 201, one 409; one client', async () => {
    const env = await startTwoApps(ctx);
    const body = { ...application, joinCode: await makeLink(env) };
    const barrier = overlap(env, 'beforeApplicationInsert');
    const both = await Promise.all([env.post(0, '/me/client-application', U_NONE, body), env.post(1, '/me/client-application', U_NONE, body)]);

    expect(barrier.arrived).toBeGreaterThanOrEqual(2);
    expect(codes(both), JSON.stringify(both.map((r) => r.body))).toEqual([201, '409 APPLICATION_EXISTS']);
    expect(await ctx.models.Client.countDocuments({ clerkUserId: U_NONE })).toBe(1);
    expect(await ctx.models.AuditLog.countDocuments({ action: 'client.join' })).toBe(1);
  });

  it('JOIN-17 Teion approves C-PEN while C-PEN uses the link → approved and Returning, no 5xx', async () => {
    const env = await startTwoApps(ctx);
    const code = await makeLink(env);
    const barrier = overlap(env, 'beforeClientStatusWrite');
    const both = await Promise.all([
      env.post(0, `/admin/clients/${env.fx.clients.PEN._id}/approve`, OWNER, {}, null),
      env.post(1, '/me/join', clerkIdOf('PEN'), { code }, null),
    ]);

    expect(barrier.arrived).toBeGreaterThanOrEqual(2);
    expect(both.every((r) => r.status < 500), JSON.stringify(both.map((r) => r.body))).toBe(true);
    expect(both[1].status).toBe(200);
    expect(await ctx.models.Client.findById(env.fx.clients.PEN._id).lean()).toMatchObject({ status: 'approved', tier: 'returning' });
  });

  it('JOIN-18 the link is turned off while U-NONE joins → in whole or not at all; a later join is refused', async () => {
    const env = await startTwoApps(ctx);
    const body = { ...application, joinCode: await makeLink(env) };
    // The join has read the link and is about to save when "off" commits
    let off;
    env.hooks[0].beforeApplicationInsert = async () => {
      off ??= await env.post(1, '/admin/regulars-link/off', OWNER, {}, null);
    };
    const joined = await env.post(0, '/me/client-application', U_NONE, body);
    expect(off.status).toBe(200);
    expect([201, 422]).toContain(joined.status);
    const client = await ctx.models.Client.findOne({ clerkUserId: U_NONE }).lean();
    if (joined.status === 201) expect(client).toMatchObject({ status: 'approved', tier: 'returning' });
    else expect(client).toBeNull();

    expect(codes([await env.post(0, '/me/client-application', 'user_late', body)])).toEqual(['422 JOIN_LINK_OFF']);
  });

  it('NCW-05 W1 at 19/20; C-NEW and C-NEW2 book different free slots at once → one 201, one 409 LIMIT_REACHED; clientCount 20', async () => {
    const env = await startTwoApps(ctx);
    const w1 = await windowAt19(ctx.models);
    // Held after both have read W1 at 19/20 and before either takes the place.
    // (Holding at beforeClaimInsert can't work: the place is taken before it,
    // so the second booking write-conflicts on W1 and never gets there.)
    const barrier = overlap(env, 'beforeWindowPlace');
    const both = await Promise.all([env.customerBook(0, 'NEW', 'STY', '2026-11-04T10:00'), env.customerBook(1, 'NEW2', 'STY', '2026-11-04T14:00')]);

    expect(barrier.arrived).toBeGreaterThanOrEqual(2);
    expect(codes(both), JSON.stringify(both.map((r) => r.body))).toEqual([201, '409 LIMIT_REACHED']);
    const loser = both.find((r) => r.status === 409);
    expect(loser.body.error.details).toMatchObject({ limit: 'new_client_window' });
    const window = await ctx.models.NewClientWindow.findById(w1._id).lean();
    expect(window.clientCount).toBe(20);
    expect(window.clientIds).toHaveLength(20);
    expect(await ctx.models.Appointment.countDocuments()).toBe(1);
  });

  it('NCW-05c W1 at 19/20; C-NEW books two different slots at once → both 201; clientCount 20', async () => {
    const env = await startTwoApps(ctx);
    const w1 = await windowAt19(ctx.models);
    const barrier = overlap(env, 'beforeTransaction');
    const both = await Promise.all([env.customerBook(0, 'NEW', 'STY', '2026-11-04T10:00'), env.customerBook(1, 'NEW', 'STY', '2026-11-04T14:00')]);

    expect(barrier.arrived).toBeGreaterThanOrEqual(2);
    expect(codes(both), JSON.stringify(both.map((r) => r.body))).toEqual([201, 201]);
    const window = await ctx.models.NewClientWindow.findById(w1._id).lean();
    expect(window.clientCount).toBe(20);
    expect(window.clientIds.map(String).filter((c) => c === String(env.fx.clients.NEW._id))).toHaveLength(1);
  });

  it('SBY-04b C-RET has 2 active entries; 2 parallel joins for different dates → one 201, one 409 LIMIT_REACHED', async () => {
    const env = await startTwoApps(ctx);
    await waitingEntry(env.fx, 'RET', '2026-11-12');
    await waitingEntry(env.fx, 'RET', '2026-11-13');
    const serviceId = String(env.fx.services.STY._id);
    const barrier = overlap(env, 'beforeStandbyGuard');
    const both = await Promise.all([
      env.post(0, '/me/standby', clerkIdOf('RET'), { serviceId, preferredDate: '2026-11-20' }),
      env.post(1, '/me/standby', clerkIdOf('RET'), { serviceId, preferredDate: '2026-11-21' }),
    ]);

    expect(barrier.arrived).toBeGreaterThanOrEqual(2);
    expect(codes(both), JSON.stringify(both.map((r) => r.body))).toEqual([201, '409 LIMIT_REACHED']);
    expect(both.find((r) => r.status === 409).body.error.details).toMatchObject({ limit: 'max_standby' });
    expect(await ctx.models.StandbyEntry.countDocuments({ clientId: env.fx.clients.RET._id, status: 'waiting' })).toBe(3);
  });

  // Owner decision 2026-10-27: deleting the account cancels upcoming bookings.
  // A booking racing the deletion either loses (refused) or commits first and
  // is then cancelled by it; an anonymized client never keeps a live booking.
  it('CLI-12c C-RET books while their user.deleted arrives → no confirmed appointment left; slot free', async () => {
    const env = await startTwoApps(ctx);
    const clientId = env.fx.clients.RET._id;
    const barrier = createBarrier(2);
    env.hooks[0].beforeClaimInsert = () => barrier.wait();
    env.hooks[1].beforeWebhookDedupeInsert = () => barrier.wait();
    const signed = signClerkEvent({ type: 'user.deleted', data: { id: clerkIdOf('RET'), deleted: true, object: 'user' } }, { secret: validEnv.CLERK_WEBHOOK_SIGNING_SECRET, id: 'msg_book_race' });
    const deliver = () => request(env.apps[1]).post('/api/v1/webhooks/clerk').set(signed.headers).send(signed.body);
    const [booked, hook] = await Promise.all([env.customerBook(0, 'RET', 'STY', '2026-11-04T10:00'), deliver()]);

    expect(barrier.arrived).toBeGreaterThanOrEqual(2);
    // A webhook that ran out of retries is redelivered by Clerk
    if (hook.status !== 200) expect((await deliver()).status).toBe(200);
    expect([201, 403, 404, 503], JSON.stringify(booked.body)).toContain(booked.status);
    expect((await ctx.models.Client.findById(clientId).lean()).anonymizedAt).toBeTruthy();
    expect(await ctx.models.Appointment.countDocuments({ clientId, status: 'confirmed' })).toBe(0);
    const live = new Set((await ctx.models.Appointment.find({ status: 'confirmed' }).lean()).map((a) => String(a._id)));
    const orphans = (await ctx.models.SlotClaim.find({ holderType: 'appointment' }).lean()).filter((c) => !live.has(String(c.holderId)));
    expect(orphans).toEqual([]);
  });

  it('F-WH-01 the same signed user.deleted to both instances at once → both 200; anonymized once; one WebhookEvent row', async () => {
    const env = await startTwoApps(ctx);
    const before = await ctx.models.Client.findById(env.fx.clients.RET._id).lean();
    const { headers, body } = signClerkEvent({ type: 'user.deleted', data: { id: clerkIdOf('RET'), deleted: true, object: 'user' } }, { secret: validEnv.CLERK_WEBHOOK_SIGNING_SECRET, id: 'msg_race' });
    const barrier = overlap(env, 'beforeWebhookDedupeInsert');
    const both = await Promise.all(env.apps.map((app) => request(app).post('/api/v1/webhooks/clerk').set(headers).send(body)));

    expect(barrier.arrived).toBeGreaterThanOrEqual(2);
    expect(both.map((r) => r.status), JSON.stringify(both.map((r) => r.body))).toEqual([200, 200]);
    const after = await ctx.models.Client.findById(before._id).lean();
    expect(after.anonymizedAt).toBeTruthy();
    expect(after.version).toBe(before.version + 1);
    expect(await ctx.models.AuditLog.countDocuments({ action: 'client.anonymize' })).toBe(1);
    expect(await ctx.models.WebhookEvent.countDocuments({ provider: 'clerk', eventId: 'msg_race' })).toBe(1);
  });
});

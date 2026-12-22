import { randomUUID } from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp, OWNER } from '../support/buildApp.js';
import { startDb } from '../support/db.js';
import { seedFixtures, clerkIdOf } from '../support/seed.js';
import { validEnv } from '../support/env.js';
import { signClerkEvent } from '../support/webhooks.js';
import { T0 } from '../support/fixtures.js';

const API = '/api/v1';
const secret = validEnv.CLERK_WEBHOOK_SIGNING_SECRET;
let ctx;
let fx;
let env;
let hooks;

beforeAll(async () => {
  ctx = await startDb();
});
afterAll(async () => {
  await ctx?.stop();
});

async function setup(options = {}) {
  await ctx.reset();
  fx = await seedFixtures(ctx.models);
  hooks = {};
  env = await buildBookingApp(ctx, { clock: createFixedClock(T0), hooks, ...options });
}
beforeEach(() => setup());

const post = (event, opts = {}) => {
  const { headers, body } = signClerkEvent(event, { secret, ...opts });
  return request(env.app).post(`${API}/webhooks/clerk`).set(headers).send(body);
};
const deleted = (name) => ({ type: 'user.deleted', data: { id: clerkIdOf(name), deleted: true, object: 'user' } });
const updated = (name, emails, primary) => ({
  type: 'user.updated',
  data: { id: clerkIdOf(name), email_addresses: emails, primary_email_address_id: primary },
});

async function seedPast(client) {
  const past = new Date('2026-09-01T14:00:00Z');
  return ctx.models.Appointment.create({
    clientId: client._id,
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
}

describe('Clerk webhooks', () => {
  it('CLI-12: user.deleted anonymizes the client, keeps appointments, and is idempotent', async () => {
    const client = fx.clients.RET;
    const appt = await seedPast(client);
    await ctx.models.Client.updateOne({ _id: client._id }, { ownerNotes: 'private', decision: { at: new Date(T0), byClerkUserId: 'user_owner1', reason: 'secret reason' } });
    await ctx.models.StandbyEntry.create({ clientId: client._id, serviceId: fx.services.STY._id, preferredDate: '2026-11-20', removeAt: new Date('2026-11-18T04:00:00Z'), status: 'waiting', addedBy: 'client', note: 'call me' });
    await ctx.models.StandbyEntry.create({ clientId: client._id, serviceId: fx.services.WIG._id, preferredDate: '2026-11-21', removeAt: new Date('2026-11-19T04:00:00Z'), status: 'removed', addedBy: 'client', note: 'old note' });
    const event = deleted('RET');
    const first = await post(event, { id: 'msg_1' });
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(first.body).toEqual({ received: true });
    const stored = await ctx.models.Client.findById(client._id).lean();
    expect(stored).toMatchObject({ firstName: 'Deleted', lastName: 'client', email: null, phone: null, clerkUserId: null, ownerNotes: '' });
    expect(stored.anonymizedAt).toEqual(new Date(T0));
    expect((await ctx.models.Appointment.findById(appt._id).lean()).clientId).toEqual(client._id);
    expect(stored.decision.reason).toBe('');
    const entries = await ctx.models.StandbyEntry.find({ clientId: client._id }).lean();
    expect(entries).toHaveLength(2);
    for (const e of entries) {
      expect(e.status).toBe('removed');
      expect(e.note).toBe('');
    }
    const audit = await ctx.models.AuditLog.find({ action: 'client.anonymize' }).lean();
    expect(audit).toHaveLength(1);
    expect(audit[0].actor.type).toBe('system');

    const again = await post(event, { id: 'msg_1' });
    expect(again.status).toBe(200);
    expect((await ctx.models.Client.findById(client._id).lean()).version).toBe(stored.version);
    expect(await ctx.models.WebhookEvent.countDocuments({ provider: 'clerk', eventId: 'msg_1' })).toBe(1);
    expect(await ctx.models.AuditLog.countDocuments({ action: 'client.anonymize' })).toBe(1);
  });

  it('an anonymized client cannot be booked or added to standby by the owner (404)', async () => {
    const client = fx.clients.RET;
    expect((await post(deleted('RET'), { id: 'msg_anon' })).status).toBe(200);
    const book = await request(env.app)
      .post(`${API}/admin/appointments`)
      .set('x-test-user', 'user_owner1')
      .set('Idempotency-Key', randomUUID())
      .send({ clientId: String(client._id), serviceId: String(fx.services.STY._id), startAt: '2026-11-04T14:00:00.000Z', notifyClient: true });
    expect(book.status, JSON.stringify(book.body)).toBe(404);
    const add = await request(env.app)
      .post(`${API}/admin/standby`)
      .set('x-test-user', 'user_owner1')
      .set('Idempotency-Key', randomUUID())
      .send({ clientId: String(client._id), serviceId: String(fx.services.STY._id), preferredDate: '2026-11-27' });
    expect(add.status, JSON.stringify(add.body)).toBe(404);
  });

  // Owner decision 2026-10-27 (01 §3): deleting the account cancels the
  // client's upcoming bookings in the anonymize transaction, freeing the slots
  // and their new-client place. Past appointments are kept for accounting.
  it('CLI-12b: user.deleted cancels upcoming bookings, frees slots and the window place; past kept; no client email', async () => {
    const writes = [];
    await setup({ onWrite: (event) => writes.push(event) });
    const client = fx.clients.NEW;
    const past = await seedPast(client);
    const window = await ctx.models.NewClientWindow.create({ opensAt: new Date(T0.getTime() - 86_400_000), closesAt: new Date(T0.getTime() + 7 * 86_400_000), maxClients: 20, active: true });
    const book = (startAt) =>
      request(env.app)
        .post(`${API}/me/appointments`)
        .set('x-test-user', clerkIdOf('NEW'))
        .set('Idempotency-Key', randomUUID())
        .send({ serviceId: String(fx.services.STY._id), startAt });
    const a = await book('2026-11-04T14:00:00.000Z');
    const b = await book('2026-11-05T14:00:00.000Z');
    expect([a.status, b.status], JSON.stringify([a.body, b.body])).toEqual([201, 201]);
    expect((await ctx.models.NewClientWindow.findById(window._id).lean()).clientCount).toBe(1);
    const outboxBefore = await ctx.models.Outbox.countDocuments();
    writes.length = 0;

    const event = deleted('NEW');
    expect((await post(event, { id: 'msg_cancel' })).status).toBe(200);

    for (const id of [a.body.id, b.body.id]) {
      const appt = await ctx.models.Appointment.findById(id).lean();
      expect(appt.status).toBe('cancelled');
      expect(appt.cancellation).toMatchObject({ byActorType: 'system', reason: 'Client account deleted', late: false });
      expect(await ctx.models.SlotClaim.countDocuments({ holderId: appt._id })).toBe(0);
    }
    expect((await ctx.models.Appointment.findById(past._id).lean()).status).toBe('completed');
    expect(await ctx.models.NewClientWindow.findById(window._id).lean()).toMatchObject({ clientCount: 0, clientIds: [] });
    const cancels = await ctx.models.AuditLog.find({ action: 'appointment.cancel' }).lean();
    expect(cancels).toHaveLength(2);
    for (const row of cancels) expect(row.actor.type).toBe('system');
    const newRows = (await ctx.models.Outbox.find().lean()).slice(outboxBefore);
    expect(newRows.length).toBeGreaterThan(0);
    expect(newRows.filter((row) => row.recipient.kind === 'client')).toEqual([]);
    expect(writes.flatMap((w) => w.salonDates).sort()).toEqual(['2026-11-04', '2026-11-05']);

    // Redelivery: nothing more happens
    expect((await post(event, { id: 'msg_cancel' })).status).toBe(200);
    expect(await ctx.models.AuditLog.countDocuments({ action: 'appointment.cancel' })).toBe(2);
  });

  // Known issues (2026-12-07): rows sent while the client had another address are theirs too
  it("CLI-12f: user.deleted clears the client's outbox addresses, including ones sent to an earlier email", async () => {
    const client = fx.clients.RET;
    const past = await seedPast(client);
    const row = (dedupeKey, kind, email, templateData) =>
      ctx.models.Outbox.create({ eventType: kind === 'owner' || templateData.appointmentId ? 'appointment.created' : 'client.approved', dedupeKey, recipient: { kind, email }, templateData, status: 'sent', nextAttemptAt: T0 });
    const byAppointment = await row('old-appt', 'client', 'old@example.com', { appointmentId: String(past._id) });
    const byClient = await row('old-approved', 'client', 'older@example.com', { clientId: String(client._id) });
    const owners = await row('owner-appt', 'owner', 'owner@example.com', { appointmentId: String(past._id) });

    expect((await post(deleted('RET'), { id: 'msg_old_addresses' })).status).toBe(200);

    const after = async (doc) => (await ctx.models.Outbox.findById(doc._id).lean()).recipient.email;
    expect(await after(byAppointment)).toBeNull();
    expect(await after(byClient)).toBeNull();
    expect(await after(owners)).toBe('owner@example.com');
  });

  // Appointment rows stay for accounting (02 §4), but the free text on them is
  // about the person: the owner's notes and the reasons people gave.
  it("CLI-12e: user.deleted erases the free text on the client's appointments; the erasure cancel keeps its own reason", async () => {
    const client = fx.clients.RET;
    const past = await seedPast(client);
    await ctx.models.Appointment.updateOne({ _id: past._id }, { ownerNotes: 'Allergic to latex' });
    const owner = (path, body) => request(env.app).post(`${API}/admin${path}`).set('x-test-user', 'user_owner1').set('Idempotency-Key', randomUUID()).send(body);
    const customer = (path, body) => request(env.app).post(`${API}/me${path}`).set('x-test-user', clerkIdOf('RET')).set('Idempotency-Key', randomUUID()).send(body);
    const book = (startAt, ownerNotes) => owner('/appointments', { clientId: String(client._id), serviceId: String(fx.services.STY._id), startAt, notifyClient: false, ownerNotes });
    const upcoming = await book('2026-11-04T14:00:00.000Z', 'Bring the blue dye');
    const byClient = await book('2026-11-05T14:00:00.000Z', 'Second visit');
    const byOwner = await book('2026-11-06T14:00:00.000Z', 'Third visit');
    expect([upcoming.status, byClient.status, byOwner.status]).toEqual([201, 201, 201]);
    expect((await customer(`/appointments/${byClient.body.id}/cancel`, { reason: 'In hospital for surgery' })).status).toBe(200);
    expect((await owner(`/appointments/${byOwner.body.id}/cancel`, { reason: 'She has a family emergency', notifyClient: false })).status).toBe(200);

    expect((await post(deleted('RET'), { id: 'msg_free_text' })).status).toBe(200);

    const rows = await ctx.models.Appointment.find({ clientId: client._id }).lean();
    expect(rows).toHaveLength(4);
    const text = JSON.stringify(rows);
    for (const words of ['Allergic to latex', 'Bring the blue dye', 'Second visit', 'Third visit', 'In hospital', 'family emergency']) expect(text).not.toContain(words);
    const erased = rows.find((r) => String(r._id) === upcoming.body.id);
    expect(erased.cancellation).toMatchObject({ byActorType: 'system', reason: 'Client account deleted' });
  });

  it("CNS-08: user.deleted erases the client's notes on past and upcoming appointments, once", async () => {
    const client = fx.clients.RET;
    const past = await seedPast(client);
    await ctx.models.Appointment.collection.updateOne({ _id: past._id }, { $set: { clientNotes: 'old note' } });
    const booked = await request(env.app)
      .post(`${API}/me/appointments`)
      .set('x-test-user', clerkIdOf('RET'))
      .set('Idempotency-Key', randomUUID())
      .send({ serviceId: String(fx.services.STY._id), startAt: '2026-11-04T14:00:00.000Z', notes: 'new note' });
    expect(booked.status, JSON.stringify(booked.body)).toBe(201);

    expect((await post(deleted('RET'), { id: 'msg_cns08' })).status).toBe(200);
    const notes = async () => (await ctx.models.Appointment.find({ clientId: client._id }).sort({ startAt: 1 }).lean()).map((a) => a.clientNotes);
    expect(await notes()).toEqual(['', '']);

    expect((await post(deleted('RET'), { id: 'msg_cns08' })).status).toBe(200);
    expect(await notes()).toEqual(['', '']);
  });

  // Erasure can't be undone from the admin side: writing a phone or email back
  // onto the record, or re-approving it, would restore what was erased (02 §4).
  it('CLI-12d: an anonymized client cannot be edited, re-approved or re-tiered by the owner (404); nothing written', async () => {
    const id = String(fx.clients.RET._id);
    expect((await post(deleted('RET'), { id: 'msg_anon_edit' })).status).toBe(200);
    const before = await ctx.models.Client.findById(id).lean();
    const owner = (method, path) => request(env.app)[method](`${API}/admin${path}`).set('x-test-user', 'user_owner1');

    const patch = await owner('patch', `/clients/${id}`).send({ phone: '+18687523174', email: 'back@example.com', version: before.version });
    expect(patch.status, JSON.stringify(patch.body)).toBe(404);
    const status = await owner('post', `/clients/${id}/status`).send({ status: 'suspended', reason: 'test' });
    expect(status.status, JSON.stringify(status.body)).toBe(404);
    const tier = await owner('post', `/clients/${id}/tier`).send({ tier: 'new' });
    expect(tier.status, JSON.stringify(tier.body)).toBe(404);

    expect(await ctx.models.Client.findById(id).lean()).toEqual(before);
    const actions = (await ctx.models.AuditLog.find({ entityId: id }).lean()).map((row) => row.action);
    expect(actions).toEqual(['client.anonymize']);
  });

  it('CLI-13: a wrong signature or an altered body -> 400 WEBHOOK_SIGNATURE_INVALID', async () => {
    const wrong = signClerkEvent(deleted('RET'), { secret: 'whsec_' + Buffer.alloc(32, 9).toString('base64') });
    const res = await request(env.app).post(`${API}/webhooks/clerk`).set(wrong.headers).send(wrong.body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('WEBHOOK_SIGNATURE_INVALID');

    const good = signClerkEvent(deleted('RET'), { secret });
    const tampered = await request(env.app).post(`${API}/webhooks/clerk`).set(good.headers).send(good.body.replace('user_ret', 'user_ret2'));
    expect(tampered.status).toBe(400);
    expect(tampered.body.error.code).toBe('WEBHOOK_SIGNATURE_INVALID');

    // a captured delivery played back later
    const old = signClerkEvent(deleted('RET'), { secret, timestamp: Math.floor(Date.now() / 1000) - 3600 });
    const replayed = await request(env.app).post(`${API}/webhooks/clerk`).set(old.headers).send(old.body);
    expect(replayed.status).toBe(400);

    const unsigned = await request(env.app).post(`${API}/webhooks/clerk`).set('content-type', 'application/json').send('{}');
    expect(unsigned.status).toBe(400);
    expect(await ctx.models.WebhookEvent.countDocuments()).toBe(0);
    expect((await ctx.models.Client.findById(fx.clients.RET._id).lean()).firstName).toBe('RET');
  });

  it('F-WH-02: a failure after the effect rolls everything back; redelivery applies it once', async () => {
    let failed = false;
    hooks.afterWebhookEffect = async () => {
      if (!failed) {
        failed = true;
        throw new Error('boom');
      }
    };
    const event = deleted('RET');
    const first = await post(event, { id: 'msg_f' });
    expect(first.status).toBe(500);
    expect(await ctx.models.WebhookEvent.countDocuments()).toBe(0);
    expect((await ctx.models.Client.findById(fx.clients.RET._id).lean()).anonymizedAt).toBeNull();

    const second = await post(event, { id: 'msg_f' });
    expect(second.status).toBe(200);
    expect((await ctx.models.Client.findById(fx.clients.RET._id).lean()).firstName).toBe('Deleted');
    expect(await ctx.models.AuditLog.countDocuments({ action: 'client.anonymize' })).toBe(1);
    expect(await ctx.models.WebhookEvent.countDocuments()).toBe(1);
  });

  it('HIS-06: the owner sees the anonymized client', async () => {
    expect((await post(deleted('RET'))).status).toBe(200);
    const res = await request(env.app).get(`${API}/admin/clients/${fx.clients.RET._id}`).set('x-test-user', OWNER);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.client).toMatchObject({ firstName: 'Deleted', lastName: 'client', email: null, phone: null });
  });

  it('user.updated sets a verified primary email and ignores an unverified one', async () => {
    const ok = await post(updated('RET', [{ id: 'idn_1', email_address: 'New.Ret@Example.com', verification: { status: 'verified' } }], 'idn_1'));
    expect(ok.status).toBe(200);
    expect((await ctx.models.Client.findById(fx.clients.RET._id).lean()).email).toBe('new.ret@example.com');

    const bad = await post(updated('RET', [{ id: 'idn_2', email_address: 'unverified@example.com', verification: { status: 'unverified' } }], 'idn_2'));
    expect(bad.status).toBe(200);
    expect((await ctx.models.Client.findById(fx.clients.RET._id).lean()).email).toBe('new.ret@example.com');
  });

  it('user.updated with an email another client holds is acknowledged without a change', async () => {
    const res = await post(updated('RET2', [{ id: 'idn_1', email_address: 'ret@example.com', verification: { status: 'verified' } }], 'idn_1'));
    expect(res.status).toBe(200);
    expect((await ctx.models.Client.findById(fx.clients.RET2._id).lean()).email).toBe('ret2@example.com');
  });

  it('an email taken between the check and the write is never swallowed: the retry skips it, nothing half-applied', async () => {
    let fired = 0;
    hooks.beforeWebhookEmailWrite = async () => {
      fired += 1;
      if (fired > 1) return;
      await ctx.models.Client.updateOne({ _id: fx.clients.RET2._id }, { email: 'race@example.com' });
    };
    const event = updated('RET', [{ id: 'idn_1', email_address: 'race@example.com', verification: { status: 'verified' } }], 'idn_1');
    // The collision aborts the attempt (write conflict or duplicate key); the bounded retry
    // re-checks, sees the email is held, and skips. Never a 200 for a half-applied attempt.
    const first = await post(event, { id: 'msg_race' });
    expect([200, 503]).toContain(first.status);
    expect(fired).toBeGreaterThanOrEqual(1);
    const second = await post(event, { id: 'msg_race' });
    expect(second.status).toBe(200);
    expect((await ctx.models.Client.findById(fx.clients.RET._id).lean()).email).toBe('ret@example.com');
    expect((await ctx.models.Client.findById(fx.clients.RET2._id).lean()).email).toBe('race@example.com');
    expect(await ctx.models.WebhookEvent.countDocuments()).toBe(1);
  });

  it('user.deleted for an unknown user -> 200 and one WebhookEvent row', async () => {
    const res = await post({ type: 'user.deleted', data: { id: 'user_nobody', deleted: true } });
    expect(res.status).toBe(200);
    expect(await ctx.models.WebhookEvent.countDocuments()).toBe(1);
    expect(await ctx.models.AuditLog.countDocuments({ action: 'client.anonymize' })).toBe(0);
  });

  it('other event types are recorded and ignored', async () => {
    const res = await post({ type: 'user.created', data: { id: 'user_x' } });
    expect(res.status).toBe(200);
    expect(await ctx.models.WebhookEvent.countDocuments()).toBe(1);
  });

  it('no secret configured -> 503', async () => {
    await setup({ env: { CLERK_WEBHOOK_SIGNING_SECRET: undefined } });
    const res = await post(deleted('RET'));
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
  });
});

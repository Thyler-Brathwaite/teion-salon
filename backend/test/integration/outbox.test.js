import { randomUUID } from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp, buildSender, OWNER } from '../support/buildApp.js';
import { bookingHttp } from '../support/bookingHttp.js';
import { startDb } from '../support/db.js';
import { seedFixtures, clerkIdOf } from '../support/seed.js';
import { createRecorderMailer } from '../support/recorderMailer.js';
import { signClerkEvent } from '../support/webhooks.js';
import { validEnv } from '../support/env.js';
import { T0, MINUTE, HOUR, tt } from '../support/fixtures.js';
import { createReminderService } from '../../src/domain/reminderService.js';
import { createOutboxRepo } from '../../src/repositories/outboxRepo.js';

let ctx;
let fx;
let clock;
let env;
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
  env = await buildBookingApp(ctx, { clock, env: { OWNER_NOTIFY_EMAIL: 'owner@example.com' } });
  http = bookingHttp(() => ({ app: env.app, fx }));
});

const makeSender = (options = {}) => buildSender(ctx, { mailer, clock, ...options });
const row = (filter) => ctx.models.Outbox.findOne(filter).lean();
const rowFor = (eventType, kind) => row({ eventType, 'recipient.kind': kind });
const WED = '2026-11-18T10:00';

describe('outbox sender (NTF)', () => {
  it('NTF-01 a booking sends the client and owner emails once, with the dedupeKey as idempotency key', async () => {
    await http.ok(http.customerBook('RET', 'STY', WED));
    const { sender } = await makeSender();
    expect(await sender.runOnce()).toEqual({ processed: 2 });
    expect(mailer.calls).toHaveLength(2);
    const rows = await ctx.models.Outbox.find({}).lean();
    for (const r of rows) {
      expect(r.status).toBe('sent');
      expect(r.providerMessageId).toMatch(/^em_/);
      expect(r.sentAt).toEqual(T0);
      expect(r.leaseOwner).toBeNull();
      expect(mailer.calls.some((c) => c.idempotencyKey === r.dedupeKey && c.to === r.recipient.email)).toBe(true);
    }
    expect(await sender.runOnce()).toEqual({ processed: 0 });
    expect(mailer.calls).toHaveLength(2);
  });

  it('NTF-02 a crash after the provider accepted: the lease recovers the row and the same key is reused', async () => {
    await http.ok(http.ownerBook('RET', 'STY', WED, { notifyClient: false }));
    let crash = true;
    const { sender } = await makeSender({
      hooks: {
        afterSend: async () => {
          if (crash) {
            crash = false;
            throw new Error('process died');
          }
        },
      },
    });
    await expect(sender.runOnce()).rejects.toThrow('process died');
    expect((await row({})).status).toBe('processing');
    expect(mailer.calls).toHaveLength(1);

    expect(await sender.runOnce()).toEqual({ processed: 0 });
    expect(mailer.calls).toHaveLength(1);

    clock.advance(120_000);
    expect(await sender.runOnce()).toEqual({ processed: 1 });
    expect(mailer.calls).toHaveLength(2);
    expect(mailer.calls[1].idempotencyKey).toBe(mailer.calls[0].idempotencyKey);
    expect(mailer.delivered.size).toBe(1);
    expect((await row({})).status).toBe('sent');
  });

  it('NTF-04 transient failures back off 1 m, 5 m, 30 m, 2 h, 6 h, then the row is dead', async () => {
    await http.ok(http.ownerBook('RET', 'STY', WED, { notifyClient: false }));
    mailer.failNext('transient', 500, 6);
    const { sender } = await makeSender();
    const delays = [1 * MINUTE, 5 * MINUTE, 30 * MINUTE, 2 * HOUR, 6 * HOUR];
    for (const [i, delay] of delays.entries()) {
      await sender.runOnce();
      const r = await row({});
      expect(r.status).toBe('pending');
      expect(r.attempts).toBe(i + 1);
      expect(r.nextAttemptAt.getTime() - clock.now().getTime()).toBe(delay);
      clock.advance(delay);
    }
    await sender.runOnce();
    const r = await row({});
    expect(r).toMatchObject({ status: 'dead', attempts: 6 });
    expect(r.lastError).toBeTruthy();
    expect(mailer.calls).toHaveLength(6);
  });

  it('NTF-04 jitter adds up to 10 percent', async () => {
    await http.ok(http.ownerBook('RET', 'STY', WED, { notifyClient: false }));
    mailer.failNext('transient', 500);
    const { sender } = await makeSender({ random: () => 1 });
    await sender.runOnce();
    expect((await row({})).nextAttemptAt.getTime() - T0.getTime()).toBe(66_000);
  });

  it('NTF-05 a permanent provider error is dead after one attempt', async () => {
    await http.ok(http.ownerBook('RET', 'STY', WED, { notifyClient: false }));
    mailer.failNext('permanent', 422);
    const { sender } = await makeSender();
    await sender.runOnce();
    expect(await row({})).toMatchObject({ status: 'dead', attempts: 1 });
    clock.advance(10 * HOUR);
    await sender.runOnce();
    expect(mailer.calls).toHaveLength(1);
  });

  it('NTF-08 a created email whose appointment was cancelled first is skipped; the cancelled emails go out', async () => {
    const appt = await http.ok(http.customerBook('RET', 'STY', WED));
    await http.ok(http.ownerCancel(appt.id), 200);
    const { sender } = await makeSender();
    await sender.runOnce();
    const created = await ctx.models.Outbox.find({ eventType: 'appointment.created' }).lean();
    expect(created).toHaveLength(2);
    for (const r of created) expect(r).toMatchObject({ status: 'skipped', lastError: 'cancelled_before_send' });
    const cancelled = await ctx.models.Outbox.find({ eventType: 'appointment.cancelled' }).lean();
    expect(cancelled).toHaveLength(2);
    for (const r of cancelled) expect(r.status).toBe('sent');
    expect(mailer.calls).toHaveLength(2);
  });

  const deleteUser = (name) => {
    const { headers, body } = signClerkEvent({ type: 'user.deleted', data: { id: clerkIdOf(name), deleted: true, object: 'user' } }, { secret: validEnv.CLERK_WEBHOOK_SIGNING_SECRET });
    return request(env.app).post('/api/v1/webhooks/clerk').set(headers).send(body);
  };
  const approve = (name) => request(env.app).post(`/api/v1/admin/clients/${fx.clients[name]._id}/approve`).set('x-test-user', OWNER).send({});

  it('NTF-10 a pending client email to an erased client is skipped and never sent', async () => {
    const res = await approve('PEN');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((await deleteUser('PEN')).status).toBe(200);
    const { sender } = await makeSender();
    await sender.runOnce();
    expect(await rowFor('client.approved', 'client')).toMatchObject({ status: 'skipped', lastError: 'recipient_erased' });
    expect(mailer.calls.some((c) => c.to === 'pen@example.com')).toBe(false);
  });

  it('Review 1b a booking client who is then deleted gets no email (the appointment was cancelled)', async () => {
    await http.ok(http.customerBook('RET', 'STY', WED));
    expect((await deleteUser('RET')).status).toBe(200);
    const { sender } = await makeSender();
    await sender.runOnce();
    expect(await rowFor('appointment.created', 'client')).toMatchObject({ status: 'skipped', lastError: 'cancelled_before_send' });
    expect(mailer.calls.some((c) => c.to === 'ret@example.com')).toBe(false);
  });

  it('a row whose appointment is gone is skipped as missing_record', async () => {
    await http.ok(http.ownerBook('RET', 'STY', WED, { notifyClient: false }));
    await ctx.models.Appointment.deleteMany({});
    const { sender } = await makeSender();
    await sender.runOnce();
    expect(await row({})).toMatchObject({ status: 'skipped', lastError: 'missing_record' });
    expect(mailer.calls).toHaveLength(0);
  });

  it('NTF-11 NTF-16 an already_sent answer marks the row sent without an id (lastError records the inference), and nothing is resent', async () => {
    await http.ok(http.ownerBook('RET', 'STY', WED, { notifyClient: false }));
    mailer.failNext('already_sent', 409);
    const { sender } = await makeSender();
    await sender.runOnce();
    expect(await row({})).toMatchObject({ status: 'sent', providerMessageId: null, lastError: 'already_sent 409' });
    await sender.runOnce();
    expect(mailer.calls).toHaveLength(1);
  });

  it('NTF-12 a 401 is retried with backoff and logged as an error, never dead', async () => {
    await http.ok(http.ownerBook('RET', 'STY', WED, { notifyClient: false }));
    mailer.failNext('transient', 401);
    const { sender, logs } = await makeSender();
    await sender.runOnce();
    const r = await row({});
    expect(r).toMatchObject({ status: 'pending', attempts: 1 });
    expect(r.nextAttemptAt).toEqual(new Date(T0.getTime() + 60_000));
    expect(logs.entries().some((e) => e.level === 50)).toBe(true);
    expect(logs.text()).not.toContain('owner@example.com');
  });

  it('EML-06: the sender gives the emails the hosted logo address', async () => {
    await http.ok(http.customerBook('RET', 'STY', WED));
    const { sender } = await makeSender({ assetBaseUrl: 'https://assets.test' });
    await sender.runOnce();
    expect(mailer.calls.length).toBeGreaterThan(0);
    for (const call of mailer.calls) expect(call.html).toContain('https://assets.test/email/logo.png');
  });

  describe('NTF-20 the approval email matches what the client can do when it is sent', () => {
    const DAY = 24 * HOUR;
    const from = (ms) => new Date(T0.getTime() + ms);
    const addWindow = (fields) => ctx.models.NewClientWindow.create({ opensAt: from(-DAY), closesAt: from(DAY), maxClients: 20, ...fields });
    const emailToPen = async () => {
      const { sender } = await makeSender();
      await sender.runOnce();
      const toPen = mailer.calls.filter((c) => c.to === 'pen@example.com');
      expect(toPen).toHaveLength(1);
      return toPen[0];
    };
    const approvePen = async () => {
      const res = await approve('PEN');
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    };

    beforeEach(() => ctx.models.NewClientWindow.deleteMany({}));

    it('an open window with a place → "You can now book online"', async () => {
      await addWindow({});
      await approvePen();
      expect((await emailToPen()).subject).toBe('You can now book online');
    });

    it('no window → the period is not set yet, and no promise to book', async () => {
      await approvePen();
      const mail = await emailToPen();
      expect(mail.subject).toBe('Your application was approved');
      expect(mail.text).toContain("hasn't been set yet");
      expect(mail.text).not.toContain('You can now book online');
    });

    it('a later window → its opening time in Trinidad time', async () => {
      await addWindow({ opensAt: tt('2026-12-07T09:00'), closesAt: tt('2026-12-14T09:00') });
      await approvePen();
      expect((await emailToPen()).text).toContain('New-client bookings open on Monday 7 December 2026, 9:00 AM (Trinidad time).');
    });

    it('a full window → every place is taken', async () => {
      await addWindow({ maxClients: 1, clientIds: [fx.clients.NEW._id], clientCount: 1 });
      await approvePen();
      expect((await emailToPen()).text).toContain('All new-client places in this period are taken.');
    });

    it('a Returning client needs no window', async () => {
      await approvePen();
      await ctx.models.Client.updateOne({ _id: fx.clients.PEN._id }, { tier: 'returning' });
      expect((await emailToPen()).subject).toBe('You can now book online');
    });

    it('a window opened between the approval and the send counts', async () => {
      await approvePen();
      await addWindow({});
      expect((await emailToPen()).subject).toBe('You can now book online');
    });
  });

  it('a settle after the lease was taken over changes nothing', async () => {
    await http.ok(http.ownerBook('RET', 'STY', WED, { notifyClient: false }));
    const { repo } = await makeSender();
    const claimed = await repo.claimNext({ now: clock.now(), leaseOwner: 'a', leaseMs: 120_000 });
    expect(claimed.attempts).toBe(1);
    expect(await repo.settle({ id: claimed._id, leaseOwner: 'b', set: { status: 'sent' } })).toBe(false);
    expect((await row({})).status).toBe('processing');
    expect(await repo.settle({ id: claimed._id, leaseOwner: 'a', set: { status: 'sent' } })).toBe(true);
  });

  it('kick() twice then idle() sends each due row exactly once', async () => {
    await http.ok(http.customerBook('RET', 'STY', WED));
    const { sender } = await makeSender();
    sender.kick();
    sender.kick();
    await sender.idle();
    expect(mailer.calls).toHaveLength(2);
    expect(mailer.delivered.size).toBe(2);
    expect(await ctx.models.Outbox.countDocuments({ status: 'sent' })).toBe(2);
  });

  it('a row the template cannot render is dead (render_failed) and does not block the next row', async () => {
    await http.ok(http.ownerBook('RET', 'STY', WED, { notifyClient: false }));
    const good = await row({});
    await ctx.models.Outbox.collection.insertOne({
      eventType: 'client.rejected',
      dedupeKey: 'poison:1',
      recipient: { kind: 'owner', email: 'owner@example.com' },
      templateData: { clientId: String(fx.clients.RET._id) },
      status: 'pending',
      attempts: 0,
      nextAttemptAt: new Date(T0.getTime() - 1000),
    });
    const { sender } = await makeSender();
    expect(await sender.runOnce()).toEqual({ processed: 2 });
    expect(await row({ dedupeKey: 'poison:1' })).toMatchObject({ status: 'dead', lastError: 'render_failed' });
    expect(mailer.calls).toHaveLength(1);
    expect((await row({ dedupeKey: good.dedupeKey })).status).toBe('sent');
  });

  it('a row reclaimed past the send budget is dead (too_many_attempts) without a send', async () => {
    await http.ok(http.ownerBook('RET', 'STY', WED, { notifyClient: false }));
    await ctx.models.Outbox.updateOne({}, { status: 'processing', attempts: 6, leaseOwner: 'old', leaseUntil: new Date(T0.getTime() - 1000) });
    const { sender } = await makeSender();
    await sender.runOnce();
    expect(await row({})).toMatchObject({ status: 'dead', lastError: 'too_many_attempts' });
    expect(mailer.calls).toHaveLength(0);
  });

  it('a kick during a drain that then fails is honoured, and the failure log has no message', async () => {
    await http.ok(http.ownerBook('RET', 'STY', WED, { notifyClient: false }));
    let fail = true;
    let sender;
    const { sender: s, logs } = await makeSender({
      hooks: {
        beforeSend: async () => {
          if (fail) {
            fail = false;
            sender.kick();
            throw Object.assign(new Error('secret@example.com'), { code: 'X1' });
          }
        },
      },
    });
    sender = s;
    sender.kick();
    await sender.idle();
    expect(logs.text()).not.toContain('secret@example.com');
    expect(logs.text()).toContain('X1');
    clock.advance(120_000);
    sender.kick();
    await sender.idle();
    expect((await row({})).status).toBe('sent');
  });

  it('NTF-09 a failure right after the outbox insert leaves no appointment, outbox row or claim', async () => {
    const failing = await buildBookingApp(ctx, {
      clock,
      env: { OWNER_NOTIFY_EMAIL: 'owner@example.com' },
      hooks: {
        afterOutboxInsert: () => {
          throw new Error('fail point: after outbox insert');
        },
      },
    });
    const res = await bookingHttp(() => ({ app: failing.app, fx })).customerBook('RET', 'STY', WED);
    expect(res.status).toBe(500);
    for (const model of ['Appointment', 'Outbox', 'SlotClaim']) expect(await ctx.models[model].countDocuments({}), model).toBe(0);
  });

  describe('NTF-13 fast path', () => {
    const wired = async () => {
      const built = await buildBookingApp(ctx, { clock, mailer, env: { OWNER_NOTIFY_EMAIL: 'owner@example.com' } });
      const kicks = vi.spyOn(built.sender, 'kick');
      return { built, kicks, h: bookingHttp(() => ({ app: built.app, fx })) };
    };

    it('a successful booking sends both emails without any runOnce call', async () => {
      const { built, h } = await wired();
      await h.ok(h.customerBook('RET', 'STY', WED));
      await built.sender.idle();
      expect(mailer.calls).toHaveLength(2);
    });

    it('a GET makes no kick', async () => {
      const { built, kicks } = await wired();
      const res = await request(built.app).get('/api/v1/health');
      expect(res.status).toBe(200);
      expect(kicks).not.toHaveBeenCalled();
    });

    it('a 409 booking makes no kick', async () => {
      const { built, kicks, h } = await wired();
      await h.ok(h.customerBook('RET', 'STY', WED));
      await built.sender.idle();
      kicks.mockClear();
      const res = await h.customerBook('RET2', 'STY', WED);
      expect(res.status).toBe(409);
      expect(kicks).not.toHaveBeenCalled();
    });
  });

  it('NTF-15 the expireAt index deletes settled rows once expireAt has passed', async () => {
    const indexes = await ctx.models.Outbox.collection.indexes();
    const ttl = indexes.find((i) => i.key.expireAt === 1);
    expect(ttl.expireAfterSeconds).toBe(0);
    expect(indexes.some((i) => i.key.sentAt === 1)).toBe(false);
  });

  it('NTF-15 settling sent or skipped sets expireAt to now + 90 days; dead rows have none', async () => {
    await http.ok(http.ownerBook('RET', 'STY', WED, { notifyClient: false }));
    const { sender } = await makeSender();
    await sender.runOnce();
    const ninety = new Date(T0.getTime() + 90 * 24 * HOUR);
    expect((await row({})).expireAt).toEqual(ninety);

    await ctx.models.Outbox.deleteMany({});
    await http.ok(http.ownerBook('RET', 'STY', '2026-11-19T10:00', { notifyClient: false }));
    await ctx.models.Appointment.deleteMany({});
    await sender.runOnce();
    expect(await row({})).toMatchObject({ status: 'skipped', expireAt: ninety });

    await ctx.models.Outbox.deleteMany({});
    await ctx.models.Appointment.deleteMany({});
    await ctx.models.Client.updateOne({ _id: fx.clients.RET._id }, { anonymizedAt: T0 });
    await ctx.models.Outbox.create({ eventType: 'client.approved', dedupeKey: 'dead:1', recipient: { kind: 'client', email: 'x@example.com' }, templateData: { clientId: String(fx.clients.PEN._id) }, status: 'pending', nextAttemptAt: T0 });
    mailer.failNext('permanent', 400);
    await sender.runOnce();
    const dead = await row({});
    expect(dead.status).toBe('dead');
    expect(dead.expireAt ?? null).toBeNull();
  });

  // Emails are rendered from the current records at send time, so a row needs
  // ids only: names copied into it would outlive an erasure.
  it('NTF-15 outbox rows carry ids, not names; erasure leaves no address of the client in the outbox', async () => {
    env = await buildBookingApp(ctx, { clock, env: { OWNER_NOTIFY_EMAIL: 'owner@example.com' }, emails: { user_zelphine: 'zelphine@example.com' } });
    const applied = await request(env.app)
      .post('/api/v1/me/client-application')
      .set('x-test-user', 'user_zelphine')
      .set('Idempotency-Key', randomUUID())
      .send({ firstName: 'Zelphine', lastName: 'Quarrington', phone: '868-555-0199', consent: true });
    expect(applied.status, JSON.stringify(applied.body)).toBe(201);
    const approved = await request(env.app).post(`/api/v1/admin/clients/${applied.body.client.id}/approve`).set('x-test-user', OWNER).send({});
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expect((await approve('PEN')).status).toBe(200);

    const rows = await ctx.models.Outbox.find({}).lean();
    expect(rows.map((r) => r.eventType).sort()).toEqual(['client.application_received', 'client.approved', 'client.approved']);
    expect(JSON.stringify(rows)).not.toMatch(/Zelphine|Quarrington/);

    const erase = signClerkEvent({ type: 'user.deleted', data: { id: 'user_zelphine', deleted: true, object: 'user' } }, { secret: validEnv.CLERK_WEBHOOK_SIGNING_SECRET });
    expect((await request(env.app).post('/api/v1/webhooks/clerk').set(erase.headers).send(erase.body)).status).toBe(200);
    const after = await ctx.models.Outbox.find({}).lean();
    expect(JSON.stringify(after)).not.toContain('zelphine@example.com');
    expect(after.filter((r) => r.recipient.email === 'pen@example.com')).toHaveLength(1);

    const { sender } = await makeSender();
    await sender.runOnce();
    const res = await request(env.app).get('/api/v1/admin/notifications?status=skipped').set('x-test-user', OWNER);
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThan(0);
    expect(JSON.stringify(res.body)).not.toContain('zelphine@example.com');
  });

  it('NTF-16 an owner retry sends under a new idempotency key round; automatic retries keep the key', async () => {
    await http.ok(http.ownerBook('RET', 'STY', WED, { notifyClient: false }));
    const { sender } = await makeSender();
    const key = (await row({})).dedupeKey;
    const kill = async () => {
      mailer.failNext('permanent', 400);
      await sender.runOnce();
      expect((await row({})).status).toBe('dead');
    };
    const retry = async () => {
      const r = await request(env.app).post(`/api/v1/admin/notifications/${(await row({}))._id}/retry`).set('x-test-user', OWNER).send({});
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    };
    await kill();
    expect(mailer.calls.at(-1).idempotencyKey).toBe(key);
    await retry();
    mailer.failNext('transient', 500);
    await sender.runOnce();
    expect(mailer.calls.at(-1).idempotencyKey).toBe(`${key}:r1`);
    clock.advance(2 * MINUTE);
    await kill();
    expect(mailer.calls.at(-1).idempotencyKey).toBe(`${key}:r1`);
    await retry();
    await sender.runOnce();
    expect(mailer.calls.at(-1).idempotencyKey).toBe(`${key}:r2`);
    expect((await row({})).sendRound).toBe(2);
  });

  it('NTF-17 a rescheduled email for an appointment cancelled since is skipped', async () => {
    const appt = await http.ok(http.customerBook('RET', 'STY', WED));
    await http.ok(http.reschedule(appt.id, '2026-11-19T10:00'), 200);
    await http.ok(http.ownerCancel(appt.id), 200);
    const { sender } = await makeSender();
    await sender.runOnce();
    const moved = await ctx.models.Outbox.find({ eventType: 'appointment.rescheduled' }).lean();
    expect(moved.length).toBeGreaterThan(0);
    for (const r of moved) expect(r).toMatchObject({ status: 'skipped', lastError: 'cancelled_before_send' });
  });
});

describe('reminders at send time (REM-04)', () => {
  // Booked at T0 for Wed 4 Nov 10:00, queued at Tue 3 Nov 10:00
  async function queued() {
    const appt = await http.ok(http.ownerBook('RET', 'STY', '2026-11-04T10:00', { notifyClient: false }));
    clock.set(tt('2026-11-03T10:00'));
    const reminders = createReminderService({ repos: { outbox: createOutboxRepo(ctx.models, ctx.connection) }, clock });
    expect(await reminders.queueDue()).toEqual({ queued: 1 });
    return appt;
  }
  const reminderSent = () => mailer.calls.filter((c) => c.subject.startsWith('Reminder'));
  const sendAll = async () => (await makeSender()).sender.runOnce();

  it('a queued reminder is sent once with the reminder subject', async () => {
    await queued();
    await sendAll();
    await sendAll();
    expect(reminderSent()).toHaveLength(1);
    expect(reminderSent()[0]).toMatchObject({ to: 'ret@example.com', subject: 'Reminder: your appointment tomorrow at 10:00 AM' });
    expect(await rowFor('appointment.reminder', 'client')).toMatchObject({ status: 'sent' });
  });

  const skippedAs = async (reason) => {
    await sendAll();
    expect(await rowFor('appointment.reminder', 'client')).toMatchObject({ status: 'skipped', lastError: reason });
    expect(reminderSent()).toHaveLength(0);
  };

  it('cancelled after queuing: skipped', async () => {
    const appt = await queued();
    await http.ok(http.ownerCancel(appt.id), 200);
    await skippedAs('cancelled_before_send');
  });

  it('moved after queuing: skipped', async () => {
    const appt = await queued();
    await http.ok(http.reschedule(appt.id, '2026-11-04T14:00', { notifyClient: false }), 200);
    await skippedAs('moved_before_send');
  });

  it('claimed after the visit started: skipped', async () => {
    await queued();
    clock.set(tt('2026-11-04T10:00'));
    await skippedAs('started_before_send');
  });

  it('final review: claimed on the visit day (a retry past midnight): skipped, never a "tomorrow" email today', async () => {
    await queued();
    clock.set(tt('2026-11-04T00:01'));
    await skippedAs('too_late');
  });

  it('final review: a client erased after queuing: skipped, and the row no longer holds the address', async () => {
    await queued();
    await ctx.models.Client.updateOne({ _id: fx.clients.RET._id }, { anonymizedAt: tt('2026-11-03T10:01') });
    await skippedAs('recipient_erased');
    expect((await rowFor('appointment.reminder', 'client')).recipient.email).toBeNull();
  });

  it('reminders switched off after queuing: skipped', async () => {
    await queued();
    await ctx.models.BookingSettings.updateOne({ _id: 'booking' }, { remindersEnabled: false });
    await skippedAs('reminders_off');
  });
});

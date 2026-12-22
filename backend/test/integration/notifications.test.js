import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp, OWNER } from '../support/buildApp.js';
import { startDb } from '../support/db.js';
import { seedFixtures, clerkIdOf } from '../support/seed.js';
import { createRecorderMailer } from '../support/recorderMailer.js';
import { T0, MINUTE } from '../support/fixtures.js';

const API = '/api/v1/admin/notifications';
let ctx;
let app;
let sender;
let mailer;
let fx;
let clock;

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
  ({ app, sender } = await buildBookingApp(ctx, { clock, mailer }));
});

const owner = (method, path = '') => request(app)[method](`${API}${path}`).set('x-test-user', OWNER);
let counter = 0;
const makeRow = (status, minutesAgo, extra = {}) => {
  counter += 1;
  return ctx.models.Outbox.create({
    eventType: 'client.application_received',
    dedupeKey: `ntf:${counter}`,
    recipient: { kind: 'owner', email: 'owner@example.com' },
    templateData: { clientId: String(fx.clients.RET._id) },
    status,
    attempts: status === 'dead' ? 6 : 1,
    nextAttemptAt: new Date(T0.getTime() - minutesAgo * MINUTE),
    lastError: status === 'dead' ? 'provider said no' : null,
    createdAt: new Date(T0.getTime() - minutesAgo * MINUTE),
    ...extra,
  });
};
const audits = () => ctx.models.AuditLog.find({ action: 'notification.retry' }).lean();

describe('owner notifications list (NTF-04, owner part)', () => {
  it('lists dead rows by default, newest first; status filter; cursor paging', async () => {
    const older = await makeRow('dead', 30);
    const newer = await makeRow('dead', 10);
    await makeRow('sent', 20);

    const res = await owner('get');
    expect(res.status).toBe(200);
    expect(res.body.data.map((r) => r.id)).toEqual([String(newer._id), String(older._id)]);
    expect(res.body.data[0]).toEqual({
      id: String(newer._id),
      eventType: 'client.application_received',
      recipient: { kind: 'owner', email: 'owner@example.com' },
      status: 'dead',
      attempts: 6,
      nextAttemptAt: expect.any(String),
      lastError: 'provider said no',
      sentAt: null,
      createdAt: expect.any(String),
    });
    expect(res.body.nextCursor).toBeNull();

    expect((await owner('get', '?status=sent')).body.data).toHaveLength(1);

    const page1 = await owner('get', '?limit=1');
    expect(page1.body.data.map((r) => r.id)).toEqual([String(newer._id)]);
    expect(page1.body.nextCursor).toEqual(expect.any(String));
    const page2 = await owner('get', `?limit=1&cursor=${page1.body.nextCursor}`);
    expect(page2.body.data.map((r) => r.id)).toEqual([String(older._id)]);
    expect(page2.body.nextCursor).toBeNull();

    // a cursor issued for another status is refused
    const other = await owner('get', `?status=sent&cursor=${page1.body.nextCursor}`);
    expect(other.status).toBe(400);
  });

  it('rejects unknown query keys and limit above 100', async () => {
    expect((await owner('get', '?foo=1')).status).toBe(400);
    expect((await owner('get', '?limit=101')).status).toBe(400);
  });

  it('a customer gets 403 on both routes', async () => {
    const row = await makeRow('dead', 5);
    const customer = clerkIdOf('RET');
    expect((await request(app).get(API).set('x-test-user', customer)).status).toBe(403);
    expect((await request(app).post(`${API}/${row._id}/retry`).set('x-test-user', customer).send({})).status).toBe(403);
  });
});

describe('owner retry of a dead notification', () => {
  it('requeues the row, audits it, and the sender then sends it', async () => {
    const row = await makeRow('dead', 5);
    const res = await owner('post', `/${row._id}/retry`).send({});
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ id: String(row._id), status: 'pending', attempts: 0, lastError: 'provider said no' });

    const [audit] = await audits();
    expect(await audits()).toHaveLength(1);
    expect(audit).toMatchObject({ entityType: 'outbox', entityId: row._id, actor: { type: 'owner', clerkUserId: OWNER }, changes: { status: ['dead', 'pending'] } });

    await sender.idle();
    expect((await ctx.models.Outbox.findById(row._id).lean()).status).toBe('sent');
    expect(mailer.calls).toHaveLength(1);
  });

  it('NTF-14 a second retry, a sent row and an unknown id are refused; the mailer ran once', async () => {
    const dead = await makeRow('dead', 5);
    const sent = await makeRow('sent', 6, { sentAt: T0 });
    expect((await owner('post', `/${dead._id}/retry`).send({})).status).toBe(200);
    await sender.idle();

    const again = await owner('post', `/${dead._id}/retry`).send({});
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('INVALID_STATE_TRANSITION');
    const onSent = await owner('post', `/${sent._id}/retry`).send({});
    expect(onSent.status).toBe(409);
    expect(onSent.body.error.code).toBe('INVALID_STATE_TRANSITION');
    expect((await owner('post', `/${new mongoose.Types.ObjectId()}/retry`).send({})).status).toBe(404);

    await sender.idle();
    expect(mailer.calls).toHaveLength(1);
    expect(await audits()).toHaveLength(1);
  });
});

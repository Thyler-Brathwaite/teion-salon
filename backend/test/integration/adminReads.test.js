// B6B-I/J/K (ADM-14..16): the closures list, the audit log and the Today summary.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp, OWNER } from '../support/buildApp.js';
import { bookingHttp } from '../support/bookingHttp.js';
import { startDb } from '../support/db.js';
import { seedFixtures, clerkIdOf } from '../support/seed.js';
import { T0, HOUR, tt } from '../support/fixtures.js';

let ctx;
let fx;
let app;
const http = bookingHttp(() => ({ app, fx }));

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

const owner = (path) => request(app).get(`/api/v1/admin${path}`).set('x-test-user', OWNER);
const closure = (startAt, endAt, publicLabel = '') => ctx.models.Closure.create({ startAt, endAt, publicLabel, reason: 'private reason', createdBy: { clerkUserId: OWNER } });

describe('GET /admin/closures (ADM-14)', () => {
  it('from today by default, oldest first, with the private reason and the public label', async () => {
    await closure(tt('2026-10-20T09:00'), tt('2026-10-21T00:00'), 'Gone');
    const today = await closure(tt('2026-11-02T13:00'), tt('2026-11-02T16:00'), 'Afternoon off');
    const later = await closure(tt('2026-12-24T00:00'), tt('2026-12-27T00:00'), 'Christmas');
    const res = await owner('/closures');
    expect(res.status).toBe(200);
    expect(res.body.data.map((c) => c.id)).toEqual([String(today._id), String(later._id)]);
    expect(res.body.data[1]).toMatchObject({ publicLabel: 'Christmas', reason: 'private reason', startAt: tt('2026-12-24T00:00').toISOString() });
  });

  it('from/to select by overlap with those salon days', async () => {
    const spans = await closure(tt('2026-11-10T00:00'), tt('2026-11-13T00:00'));
    await closure(tt('2026-11-20T09:00'), tt('2026-11-20T12:00'));
    const res = await owner('/closures?from=2026-11-12&to=2026-11-15');
    expect(res.body.data.map((c) => c.id)).toEqual([String(spans._id)]);
    expect((await owner('/closures?from=2026-11-15&to=2026-11-12')).status).toBe(400);
  });
});

describe('GET /admin/audit (ADM-15)', () => {
  it('an appointment\'s rows, newest first, paged once each, with no Clerk id', async () => {
    const booked = await http.ownerBook('RET', 'STY', '2026-11-04T11:00');
    const id = booked.body.id;
    const patch = await request(app).patch(`/api/v1/admin/appointments/${id}`).set('x-test-user', OWNER).send({ ownerNotes: 'note', version: booked.body.version });
    expect(patch.status).toBe(200);
    const cancel = await request(app).post(`/api/v1/admin/appointments/${id}/cancel`).set('x-test-user', OWNER).set('Idempotency-Key', randomUUID()).send({ reason: 'Asked to', notifyClient: false });
    expect(cancel.status).toBe(200);

    const res = await owner(`/audit?entityType=appointment&entityId=${id}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data.map((r) => r.action)).toEqual(['appointment.cancel', 'appointment.notes_updated', 'appointment.create']);
    expect(res.body.data[0]).toMatchObject({ id: expect.any(String), at: expect.any(String), actor: { type: 'owner' }, entityType: 'appointment', entityId: id });
    expect(JSON.stringify(res.body)).not.toContain(OWNER);

    const seen = [];
    let cursor = null;
    do {
      const page = await owner(`/audit?entityType=appointment&entityId=${id}&limit=1${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      seen.push(...page.body.data.map((r) => r.action));
      cursor = page.body.nextCursor;
    } while (cursor);
    expect(seen).toEqual(['appointment.cancel', 'appointment.notes_updated', 'appointment.create']);
  });

  it('filters by type and salon days; unknown types are 400', async () => {
    await http.ownerBook('RET', 'STY', '2026-11-04T11:00');
    const settings = await owner('/settings/booking');
    const { timezone, slotGranularityMinutes, version, ...rest } = settings.body;
    expect(timezone && slotGranularityMinutes).toBeTruthy();
    expect((await request(app).put('/api/v1/admin/settings/booking').set('x-test-user', OWNER).send({ ...rest, ownerHoldMinutes: 30, version })).status).toBe(200);
    expect((await owner('/audit?entityType=settings')).body.data.map((r) => r.action)).toEqual(['settings.updated']);
    expect((await owner('/audit?from=2026-11-02&to=2026-11-02')).body.data).toHaveLength(2);
    expect((await owner('/audit?from=2026-11-03')).body.data).toHaveLength(0);
    expect((await owner('/audit?entityType=nope')).status).toBe(400);
  });
});

describe('GET /admin/audit subjects (ADM-19, F7C1-J)', () => {
  const post = (path, body, key = true) => {
    const req = request(app).post(`/api/v1/admin${path}`).set('x-test-user', OWNER);
    return (key ? req.set('Idempotency-Key', randomUUID()) : req).send(body);
  };
  const rowOf = (res, action) => res.body.data.find((r) => r.action === action);
  const RET = { firstName: 'RET', lastName: 'Client' };

  it('an appointment row names its client, start and service', async () => {
    const booked = await http.ownerBook('RET', 'STY', '2026-11-04T11:00');
    expect(booked.status, JSON.stringify(booked.body)).toBe(201);
    const res = await owner('/audit?entityType=appointment');
    expect(rowOf(res, 'appointment.create').subject).toEqual({ client: RET, startAt: tt('2026-11-04T11:00').toISOString(), serviceName: 'Service STY' });
  });

  it('client, standby and hold rows carry their own subjects; closure and settings rows carry null', async () => {
    await ctx.models.Client.updateOne({ _id: fx.clients.PEN._id }, { application: { submittedAt: tt('2026-11-01T10:00') } });
    expect((await post(`/clients/${fx.clients.PEN._id}/approve`, {}, false)).status).toBe(200);
    const added = await post('/standby', { clientId: String(fx.clients.RET._id), serviceId: String(fx.services.STY._id), preferredDate: '2026-11-11' });
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    const held = await post('/holds', { serviceId: String(fx.services.STY._id), startAt: tt('2026-11-05T09:00').toISOString() });
    expect(held.status, JSON.stringify(held.body)).toBe(201);
    const closed = await post('/closures', { startAt: tt('2026-11-12T00:00').toISOString(), endAt: tt('2026-11-13T00:00').toISOString(), publicLabel: 'Holiday' });
    expect(closed.status, JSON.stringify(closed.body)).toBe(201);

    const res = await owner('/audit');
    expect(rowOf(res, 'client.approve').subject).toEqual({ client: { firstName: 'PEN', lastName: 'Client' } });
    expect(rowOf(res, 'standby.owner_add').subject).toEqual({ client: RET, serviceName: 'Service STY', preferredDate: '2026-11-11' });
    expect(rowOf(res, 'hold.create').subject).toEqual({ startAt: tt('2026-11-05T09:00').toISOString(), serviceName: 'Service STY' });
    expect(rowOf(res, 'closure.create').subject).toBeNull();
    const json = JSON.stringify(res.body);
    for (const secret of ['@example.com', '+1868555', OWNER, 'clerkUserId']) expect(json, secret).not.toContain(secret);
  });

  it('a row whose item is gone carries null, not an error', async () => {
    const made = await request(app).post('/api/v1/admin/services').set('x-test-user', OWNER).send({ name: 'Gone soon', group: 'cutting', durationMinutes: 60, bufferAfterMinutes: 15 });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect((await request(app).delete(`/api/v1/admin/services/${made.body.id}`).set('x-test-user', OWNER)).status).toBe(204);
    const res = await owner('/audit?entityType=service');
    expect(res.status).toBe(200);
    expect(rowOf(res, 'service.created').subject).toBeNull();
    expect(rowOf(res, 'service.deleted').subject).toBeNull();
  });
});

describe('GET /admin/summary (ADM-16)', () => {
  it('counts applicants, missing outcomes, failed emails and live holds', async () => {
    // PEN is pending; give it an application
    await ctx.models.Client.updateOne({ _id: fx.clients.PEN._id }, { application: { submittedAt: tt('2026-11-01T10:00') } });
    // An appointment that ended yesterday with no outcome
    const s = fx.services.STY;
    await ctx.models.Appointment.create({
      clientId: fx.clients.RET._id,
      service: { serviceId: s._id, name: s.name, durationMinutes: 60, bufferAfterMinutes: 15, priceCents: s.priceCents, currency: 'TTD', serviceVersion: 1 },
      startAt: tt('2026-11-01T10:00'),
      endAt: tt('2026-11-01T11:00'),
      blockEndAt: tt('2026-11-01T11:15'),
      salonDate: '2026-11-01',
      timezone: 'America/Port_of_Spain',
      status: 'confirmed',
      source: 'admin',
      createdBy: { actorType: 'owner', clerkUserId: OWNER },
      createdAt: tt('2026-10-20T10:00'),
      updatedAt: tt('2026-10-20T10:00'),
    });
    await ctx.models.Outbox.create({ eventType: 'appointment.created', dedupeKey: 'dead-1', recipient: { kind: 'owner', email: 'o@example.com' }, templateData: {}, status: 'dead', nextAttemptAt: T0 });
    const hold = await request(app).post('/api/v1/admin/holds').set('x-test-user', OWNER).set('Idempotency-Key', randomUUID()).send({ serviceId: String(s._id), startAt: tt('2026-11-05T09:00').toISOString() });
    expect(hold.status, JSON.stringify(hold.body)).toBe(201);
    await ctx.models.OwnerHold.create({ startAt: tt('2026-11-06T09:00'), blockEndAt: tt('2026-11-06T10:15'), serviceId: s._id, status: 'active', expiresAt: new Date(T0.getTime() - HOUR), createdByClerkUserId: OWNER });

    const res = await owner('/summary');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual({ date: '2026-11-02', applicationsWaiting: 1, needsOutcome: 1, failedEmails: 1, activeHolds: 1, problemsUnseen: 1, holidaysToDecide: [] });
  });

  it('a customer is 403 on all three', async () => {
    for (const path of ['/closures', '/audit', '/summary']) {
      expect((await request(app).get(`/api/v1/admin${path}`).set('x-test-user', clerkIdOf('RET'))).status, path).toBe(403);
    }
  });
});

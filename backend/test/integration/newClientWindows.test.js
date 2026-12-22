import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp, OWNER } from '../support/buildApp.js';
import { startDb } from '../support/db.js';
import { seedFixtures, clerkIdOf } from '../support/seed.js';
import { bookingHttp, expectError } from '../support/bookingHttp.js';
import { T0, HOUR, tt } from '../support/fixtures.js';

const API = '/api/v1';
const DAY = 24 * HOUR;
let ctx;
let fx;
let app;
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
  ({ app } = await buildBookingApp(ctx, { clock }));
});

const http = bookingHttp(() => ({ app, fx }));
const admin = (method, path) => request(app)[method](`${API}/admin/new-client-windows${path}`).set('x-test-user', OWNER);

// W1 per 08 §0: opens T0 − 1 d, closes T0 + 7 d, 20 places
const W1_OPENS = new Date(T0.getTime() - DAY);
const W1_CLOSES = new Date(T0.getTime() + 7 * DAY);
const W1 = { opensAt: W1_OPENS.toISOString(), closesAt: W1_CLOSES.toISOString(), maxClients: 20, active: true, note: 'November' };

async function createWindow(body = W1) {
  const res = await admin('post', '').send(body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body;
}

const windowDoc = (id) => ctx.models.NewClientWindow.findById(id).lean();
const ids = (list) => list.map(String);
const clientId = (name) => String(fx.clients[name]._id);
const others = (n) => Array.from({ length: n }, () => new mongoose.Types.ObjectId());
const fill = (windowId, clientIds) => ctx.models.NewClientWindow.updateOne({ _id: windowId }, { clientIds, clientCount: clientIds.length });
const appointmentDoc = (id) => ctx.models.Appointment.findById(id).lean();

describe('owner window CRUD', () => {
  it('POST creates W1 with the admin shape and one audit row; GET lists it', async () => {
    const w = await createWindow();
    expect(w).toEqual({ id: expect.any(String), opensAt: W1.opensAt, closesAt: W1.closesAt, maxClients: 20, clientCount: 0, active: true, note: 'November', version: 0 });
    expect(await ctx.models.AuditLog.countDocuments({ action: 'window.create', entityId: w.id })).toBe(1);
    const list = await admin('get', '');
    expect(list.status).toBe(200);
    expect(list.body.data).toEqual([w]);
  });

  it('opensAt not before closesAt -> 400', async () => {
    const res = await admin('post', '').send({ ...W1, closesAt: W1.opensAt });
    expectError(res, 400, 'VALIDATION_FAILED');
    expect(await ctx.models.NewClientWindow.countDocuments()).toBe(0);
  });

  it.each([
    ['maxClients 0', { maxClients: 0 }],
    ['maxClients 501', { maxClients: 501 }],
    ['an unknown field', { clientCount: 3 }],
  ])('%s -> 400', async (_label, change) => {
    expectError(await admin('post', '').send({ ...W1, ...change }), 400, 'VALIDATION_FAILED');
  });

  it('NCW-09: an overlapping window -> 400 (path opensAt); an adjacent one is fine', async () => {
    await createWindow();
    const overlap = await admin('post', '').send({ ...W1, opensAt: T0.toISOString(), closesAt: new Date(T0.getTime() + 10 * DAY).toISOString() });
    expectError(overlap, 400, 'VALIDATION_FAILED');
    expect(overlap.body.error.details.fields.map((f) => f.path)).toContain('opensAt');
    await createWindow({ ...W1, opensAt: W1.closesAt, closesAt: new Date(W1_CLOSES.getTime() + 7 * DAY).toISOString() });
  });

  it('an inactive window still counts for overlap', async () => {
    await createWindow({ ...W1, active: false });
    expectError(await admin('post', '').send(W1), 400, 'VALIDATION_FAILED');
  });

  it('PATCH is conditional on version: stale -> 409 VERSION_CONFLICT; unknown -> 404', async () => {
    const w = await createWindow();
    const res = await admin('patch', `/${w.id}`).send({ note: 'Updated', version: 0 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ note: 'Updated', version: 1 });
    expect(await ctx.models.AuditLog.countDocuments({ action: 'window.update', entityId: w.id })).toBe(1);
    expectError(await admin('patch', `/${w.id}`).send({ note: 'Again', version: 0 }), 409, 'VERSION_CONFLICT');
    expectError(await admin('patch', `/${new mongoose.Types.ObjectId()}`).send({ note: 'x', version: 0 }), 404, 'NOT_FOUND');
  });

  it('PATCH that makes the window overlap another -> 400; dates inverted -> 400', async () => {
    const w = await createWindow();
    const later = await createWindow({ ...W1, opensAt: new Date(W1_CLOSES.getTime() + DAY).toISOString(), closesAt: new Date(W1_CLOSES.getTime() + 9 * DAY).toISOString() });
    expectError(await admin('patch', `/${later.id}`).send({ opensAt: W1.opensAt, version: 0 }), 400, 'VALIDATION_FAILED');
    expectError(await admin('patch', `/${w.id}`).send({ closesAt: W1.opensAt, version: 0 }), 400, 'VALIDATION_FAILED');
  });

  it('a customer cannot use the admin routes', async () => {
    const res = await request(app).get(`${API}/admin/new-client-windows`).set('x-test-user', clerkIdOf('NEW'));
    expect(res.status).toBe(403);
  });

  it('DELETE with clientCount 1 -> 409 INVALID_STATE_TRANSITION; with 0 -> 200', async () => {
    const w = await createWindow();
    const a = await http.ok(http.customerBook('NEW', 'STY', '2026-11-04T10:00'));
    expectError(await admin('delete', `/${w.id}`), 409, 'INVALID_STATE_TRANSITION');
    expect(await windowDoc(w.id)).not.toBeNull();
    await http.ok(http.ownerCancel(a.id), 200);
    const res = await admin('delete', `/${w.id}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(await windowDoc(w.id)).toBeNull();
    expect(await ctx.models.AuditLog.countDocuments({ action: 'window.delete', entityId: w.id })).toBe(1);
    expectError(await admin('delete', `/${w.id}`), 404, 'NOT_FOUND');
  });
});

describe('NCW: booking inside windows', () => {
  it('NCW-01: C-NEW books STY WED 10:00 -> 201; W1 holds C-NEW; the appointment has newClientWindowId', async () => {
    const w = await createWindow();
    const a = await http.ok(http.customerBook('NEW', 'STY', '2026-11-04T10:00'));
    const doc = await windowDoc(w.id);
    expect(ids(doc.clientIds)).toEqual([clientId('NEW')]);
    expect(doc.clientCount).toBe(1);
    expect(String((await appointmentDoc(a.id)).newClientWindowId)).toBe(w.id);
    expect((await admin('get', '')).body.data[0].clientCount).toBe(1);
  });

  it('NCW-02: no open window, the next opens 2026-12-01 -> 403 with details.nextWindowOpensAt', async () => {
    const opensAt = tt('2026-12-01T00:00');
    await createWindow({ ...W1, opensAt: opensAt.toISOString(), closesAt: tt('2026-12-15T00:00').toISOString() });
    const res = await http.customerBook('NEW', 'STY', '2026-11-04T10:00');
    expectError(res, 403, 'NEW_CLIENT_WINDOW_CLOSED');
    expect(res.body.error.details.nextWindowOpensAt).toBe('2026-12-01T04:00:00.000Z');
  });

  it('NCW-03: no window -> C-RET books -> 201', async () => {
    await http.ok(http.customerBook('RET', 'STY', '2026-11-04T10:00'));
  });

  it('NCW-04: at opensAt and closesAt − 1 ms -> 201; at closesAt -> 403', async () => {
    await createWindow();
    clock.set(W1_OPENS);
    await http.ok(http.customerBook('NEW', 'STY', '2026-11-20T10:00'));
    clock.set(W1_CLOSES.getTime() - 1);
    await http.ok(http.customerBook('NEW', 'STY', '2026-11-20T12:00'));
    clock.set(W1_CLOSES);
    expectError(await http.customerBook('NEW', 'STY', '2026-11-20T14:00'), 403, 'NEW_CLIENT_WINDOW_CLOSED');
  });

  it('NCW-05b: W1 at 20/20 including C-NEW -> C-NEW books again 201; C-NEW2 -> 409 LIMIT_REACHED (new_client_window)', async () => {
    const w = await createWindow();
    await fill(w.id, [fx.clients.NEW._id, ...others(19)]);
    const a = await http.ok(http.customerBook('NEW', 'STY', '2026-11-04T10:00'));
    expect(String((await appointmentDoc(a.id)).newClientWindowId)).toBe(w.id);
    const res = await http.customerBook('NEW2', 'STY', '2026-11-04T12:00');
    expectError(res, 409, 'LIMIT_REACHED');
    expect(res.body.error.details).toEqual({ limit: 'new_client_window' });
    const doc = await windowDoc(w.id);
    expect(doc.clientCount).toBe(20);
    expect(ids(doc.clientIds)).not.toContain(clientId('NEW2'));
    expect(await ctx.models.Appointment.countDocuments({ clientId: fx.clients.NEW2._id })).toBe(0);
  });

  it('NCW-06: no window -> owner books C-NEW without an override 403; with NEW_CLIENT_WINDOW_CLOSED and a reason 201, recorded and audited', async () => {
    expectError(await http.ownerBook('NEW', 'STY', '2026-11-04T10:00'), 403, 'NEW_CLIENT_WINDOW_CLOSED');
    const override = { rule: 'NEW_CLIENT_WINDOW_CLOSED', reason: 'Teion invited her' };
    const a = await http.ok(http.ownerBook('NEW', 'STY', '2026-11-04T10:00', { overrides: [override] }));
    expect(a.policyOverrides).toEqual([override]);
    const audit = await ctx.models.AuditLog.findOne({ action: 'appointment.create', entityId: a.id }).lean();
    expect(audit.changes.policyOverrides).toEqual([override]);
    expect((await appointmentDoc(a.id)).newClientWindowId).toBeNull();
  });

  it('NCW-07: W1 closes T0 + 7 d -> C-NEW books FRI 2026-12-18 -> 201', async () => {
    await createWindow();
    await http.ok(http.customerBook('NEW', 'STY', '2026-12-18T10:00'));
  });

  it('NCW-08: two bookings in W1; cancelling one keeps the place, the owner cancelling the other frees it', async () => {
    const w = await createWindow();
    const first = await http.ok(http.customerBook('NEW', 'STY', '2026-11-04T10:00'));
    const second = await http.ok(http.customerBook('NEW', 'STY', '2026-11-20T10:00'));
    expect((await windowDoc(w.id)).clientCount).toBe(1);
    await http.ok(http.customerCancel('NEW', first.id), 200);
    let doc = await windowDoc(w.id);
    expect(doc.clientCount).toBe(1);
    expect(ids(doc.clientIds)).toEqual([clientId('NEW')]);
    await http.ok(http.ownerCancel(second.id), 200);
    doc = await windowDoc(w.id);
    expect(doc.clientCount).toBe(0);
    expect(doc.clientIds).toEqual([]);
  });

  it('NCW-09: lowering maxClients below clientCount is allowed and blocks only new places', async () => {
    const w = await createWindow();
    await http.ok(http.customerBook('NEW', 'STY', '2026-11-04T10:00'));
    await ctx.models.NewClientWindow.updateOne({ _id: w.id }, { $push: { clientIds: new mongoose.Types.ObjectId() }, $inc: { clientCount: 1 } });
    expectError(await admin('patch', `/${w.id}`).send({ maxClients: 0, version: 0 }), 400, 'VALIDATION_FAILED');
    const res = await admin('patch', `/${w.id}`).send({ maxClients: 1, version: 0 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ maxClients: 1, clientCount: 2 });
    await http.ok(http.customerBook('NEW', 'STY', '2026-11-04T12:00'));
    const refused = await http.customerBook('NEW2', 'STY', '2026-11-04T14:00');
    expectError(refused, 409, 'LIMIT_REACHED');
    expect(refused.body.error.details).toEqual({ limit: 'new_client_window' });
    expect((await windowDoc(w.id)).clientCount).toBe(2);
  });
});

describe('review focus', () => {
  it('1: owner bookings never take or need a place', async () => {
    const w = await createWindow();
    await fill(w.id, others(20));
    const a = await http.ok(http.ownerBook('NEW', 'STY', '2026-11-04T10:00'));
    expect((await appointmentDoc(a.id)).newClientWindowId).toBeNull();
    const doc = await windowDoc(w.id);
    expect(doc.clientCount).toBe(20);
    expect(ids(doc.clientIds)).not.toContain(clientId('NEW'));

    await fill(w.id, []);
    const b = await http.ok(http.ownerBook('NEW', 'STY', '2026-11-04T12:00'));
    expect((await appointmentDoc(b.id)).newClientWindowId).toBeNull();
    expect(await windowDoc(w.id)).toMatchObject({ clientIds: [], clientCount: 0 });
  });

  it('2: a deactivated window still frees the place when the booking is cancelled', async () => {
    const w = await createWindow();
    const a = await http.ok(http.customerBook('NEW', 'STY', '2026-11-04T10:00'));
    const patched = await admin('patch', `/${w.id}`).send({ active: false, version: 0 });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    expect(patched.body.active).toBe(false);
    await http.ok(http.customerCancel('NEW', a.id), 200);
    expect(await windowDoc(w.id)).toMatchObject({ clientIds: [], clientCount: 0 });
  });

  it('3: a completed booking keeps the place when the other is cancelled', async () => {
    const w = await createWindow();
    const first = await http.ok(http.customerBook('NEW', 'STY', '2026-11-04T10:00'));
    const second = await http.ok(http.customerBook('NEW', 'STY', '2026-11-20T10:00'));
    clock.set(tt('2026-11-04T12:00'));
    await http.ok(http.outcome(first.id, 'complete'), 200);
    await http.ok(http.ownerCancel(second.id), 200);
    const doc = await windowDoc(w.id);
    expect(doc.clientCount).toBe(1);
    expect(ids(doc.clientIds)).toEqual([clientId('NEW')]);
    // CLI-11: completion made C-NEW returning
    expect((await ctx.models.Client.findById(fx.clients.NEW._id).lean()).tier).toBe('returning');
  });
});

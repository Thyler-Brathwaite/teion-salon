// ADM-05: every admin mutation route writes exactly one audit row, in the same transaction as its change.
// The route list is read from the mounted admin router, so a new write route without a case here fails.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createFixedClock } from '../../src/lib/clock.js';
import { defaultRouters } from '../../src/routes/index.js';
import { buildBookingApp, OWNER } from '../support/buildApp.js';
import { bookingHttp } from '../support/bookingHttp.js';
import { startDb } from '../support/db.js';
import { seedFixtures } from '../support/seed.js';
import { T0, tt } from '../support/fixtures.js';

let ctx;
let fx;
let app;
let services;
let clock;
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
  clock = createFixedClock(T0);
  ({ app, services } = await buildBookingApp(ctx, { clock }));
});

const send = (method, path, body, { key = false } = {}) => {
  const req = request(app)[method](`/api/v1/admin${path}`).set('x-test-user', OWNER);
  if (key) req.set('Idempotency-Key', randomUUID());
  return body === undefined ? req : req.send(body);
};
const id = (name) => String(fx.clients[name]._id);
const svc = (name) => String(fx.services[name]._id);

// An appointment that has started (for Completed / No-show), stamped explicitly
async function pastAppointment() {
  const s = fx.services.STY;
  const doc = await ctx.models.Appointment.create({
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
  return String(doc._id);
}

const booked = async () => (await http.ownerBook('RET', 'STY', '2026-11-04T11:00')).body;
const hold = async () => (await send('post', '/holds', { serviceId: svc('STY'), startAt: tt('2026-11-05T09:00').toISOString() }, { key: true })).body.hold;
const windowBody = { opensAt: tt('2026-11-10T00:00').toISOString(), closesAt: tt('2026-11-20T00:00').toISOString(), maxClients: 20, active: true };
const hoursWeek = async () => (await send('get', '/opening-hours')).body;

// Each case: an optional setup (its own audit rows are not counted), then the one call being checked
const CASES = {
  'POST /appointments': { act: () => http.ownerBook('RET', 'STY', '2026-11-04T11:00') },
  'PATCH /appointments/:id': { setup: booked, act: (a) => send('patch', `/appointments/${a.id}`, { ownerNotes: 'x', version: a.version }) },
  'POST /appointments/:id/cancel': { setup: booked, act: (a) => send('post', `/appointments/${a.id}/cancel`, { reason: 'Asked', notifyClient: false }, { key: true }) },
  'POST /appointments/:id/reschedule': { setup: booked, act: (a) => send('post', `/appointments/${a.id}/reschedule`, { startAt: tt('2026-11-05T11:00').toISOString(), notifyClient: false }, { key: true }) },
  'POST /appointments/:id/complete': { setup: pastAppointment, act: (a) => send('post', `/appointments/${a}/complete`, {}) },
  'POST /appointments/:id/no-show': { setup: pastAppointment, act: (a) => send('post', `/appointments/${a}/no-show`, {}) },
  'POST /closures': { act: () => send('post', '/closures', { startAt: tt('2026-11-07T09:00').toISOString(), endAt: tt('2026-11-07T12:00').toISOString() }, { key: true }) },
  'DELETE /closures/:id': {
    setup: async () => (await send('post', '/closures', { startAt: tt('2026-11-07T09:00').toISOString(), endAt: tt('2026-11-07T12:00').toISOString() }, { key: true })).body.id,
    act: (c) => send('delete', `/closures/${c}`),
  },
  // The regulars' link (01 §3.58)
  'POST /regulars-link': { act: () => send('post', '/regulars-link', {}) },
  'POST /regulars-link/on': { setup: () => send('post', '/regulars-link', {}), act: () => send('post', '/regulars-link/on', {}) },
  'POST /regulars-link/off': { setup: () => send('post', '/regulars-link', {}), act: () => send('post', '/regulars-link/off', {}) },
  'POST /holidays/:date/keep-open': { act: () => send('post', '/holidays/2026-12-26/keep-open') },
  'POST /holds': { act: () => send('post', '/holds', { serviceId: svc('STY'), startAt: tt('2026-11-05T09:00').toISOString() }, { key: true }) },
  'POST /holds/:id/extend': { setup: hold, act: (h) => send('post', `/holds/${h.id}/extend`) },
  'POST /holds/:id/release': { setup: hold, act: (h) => send('post', `/holds/${h.id}/release`) },
  'POST /standby': { act: () => send('post', '/standby', { clientId: id('RET'), serviceId: svc('STY'), preferredDate: '2026-11-20' }, { key: true }) },
  'DELETE /standby/:id': {
    setup: async () => (await send('post', '/standby', { clientId: id('RET'), serviceId: svc('STY'), preferredDate: '2026-11-20' }, { key: true })).body.id,
    act: (e) => send('delete', `/standby/${e}`),
  },
  'POST /clients': { act: () => send('post', '/clients', { firstName: 'Walk', lastName: 'In', tier: 'new' }, { key: true }) },
  'PATCH /clients/:id': { act: () => send('patch', `/clients/${id('RET')}`, { firstName: 'Renamed', version: fx.clients.RET.version }) },
  'POST /clients/:id/approve': { act: () => send('post', `/clients/${id('PEN')}/approve`, {}) },
  'POST /clients/:id/reject': { act: () => send('post', `/clients/${id('PEN')}/reject`, { reason: 'No' }) },
  'POST /clients/:id/status': { act: () => send('post', `/clients/${id('SUS')}/status`, { status: 'approved', reason: 'Back' }) },
  'POST /clients/:id/tier': { act: () => send('post', `/clients/${id('RET2')}/tier`, { tier: 'new' }) },
  'POST /clients/:id/link': { act: () => send('post', `/clients/${id('RET')}/link`, { fromClientId: id('WALK') }) },
  'POST /new-client-windows': { act: () => send('post', '/new-client-windows', windowBody) },
  'PATCH /new-client-windows/:id': { setup: async () => (await send('post', '/new-client-windows', windowBody)).body, act: (w) => send('patch', `/new-client-windows/${w.id}`, { maxClients: 10, version: w.version }) },
  'DELETE /new-client-windows/:id': { setup: async () => (await send('post', '/new-client-windows', windowBody)).body, act: (w) => send('delete', `/new-client-windows/${w.id}`) },
  'POST /notifications/:id/retry': {
    setup: async () =>
      String((await ctx.models.Outbox.create({ eventType: 'appointment.created', dedupeKey: 'dead-1', recipient: { kind: 'owner', email: 'o@example.com' }, templateData: {}, status: 'dead', nextAttemptAt: T0 }))._id),
    act: (n) => send('post', `/notifications/${n}/retry`, {}),
  },
  // B6c: one failed email of the cause, so one retry and one audit row
  'POST /notifications/retry': {
    setup: () => ctx.models.Outbox.create({ eventType: 'appointment.created', dedupeKey: 'dead-2', recipient: { kind: 'owner', email: 'o@example.com' }, templateData: {}, status: 'dead', nextAttemptAt: T0, lastError: 'permanent 422' }),
    act: () => send('post', '/notifications/retry', { cause: 'address' }),
  },
  'POST /problems/:id/seen': {
    setup: async () =>
      String((await ctx.models.Problem.create({ fingerprint: 'fp', kind: 'server_error', area: 'GET /api/v1/x', count: 1, firstSeenAt: T0, lastSeenAt: T0, expireAt: T0 }))._id),
    act: (p) => send('post', `/problems/${p}/seen`, {}),
  },
  'POST /services': { act:() => send('post', '/services', { name: 'Silk Press', group: 'cutting', durationMinutes: 60, bufferAfterMinutes: 15 }) },
  'PATCH /services/:id': { act: () => send('patch', `/services/${svc('STY')}`, { priceCents: 1, version: fx.services.STY.version }) },
  'POST /services/:id/archive': { act: () => send('post', `/services/${svc('Z60')}/archive`, {}) },
  'DELETE /services/:id': { act: () => send('delete', `/services/${svc('Z60')}`) },
  // Pricing part 2: one row for the move (the swapped neighbour has none) and one for the restore
  'POST /services/:id/move': { act: () => send('post', `/services/${svc('WIG')}/move`, { direction: 'up', version: fx.services.WIG.version }) },
  'POST /services/:id/restore': { act: () => send('post', `/services/${svc('ARC')}/restore`, {}) },
  'PUT /settings/booking': {
    setup: async () => (await send('get', '/settings/booking')).body,
    act: ({ timezone, slotGranularityMinutes, ...rest }) => (timezone && slotGranularityMinutes ? send('put', '/settings/booking', { ...rest, ownerHoldMinutes: 30 }) : null),
  },
  'PUT /opening-hours': { setup: hoursWeek, act: (week) => send('put', '/opening-hours', { days: week.days.map((d) => (d.weekday === 3 ? { weekday: 3, intervals: [] } : d)), version: week.version }) },
};

// Every non-GET route the admin router mounts, as "METHOD /path"
function adminWriteRoutes() {
  const { admin } = defaultRouters({ services, clock, limiters: { write: {}, me: {} } });
  const out = [];
  const walk = (stack) => {
    for (const layer of stack) {
      if (layer.route) {
        for (const method of Object.keys(layer.route.methods)) if (method !== 'get' && method !== '_all') out.push(`${method.toUpperCase()} ${layer.route.path}`);
      } else if (layer.handle?.stack) walk(layer.handle.stack);
    }
  };
  walk(admin.stack);
  return [...new Set(out)].sort();
}

const audits = () => ctx.models.AuditLog.countDocuments();

describe('ADM-05 every admin write leaves exactly one audit row', () => {
  it('every mounted admin write route has a case', () => {
    expect(adminWriteRoutes()).toEqual(Object.keys(CASES).sort());
  });

  for (const [route, { setup, act }] of Object.entries(CASES)) {
    it(route, async () => {
      const prepared = setup ? await setup() : undefined;
      const before = await audits();
      const res = await act(prepared);
      expect(res.status, `${route}: ${JSON.stringify(res.body)}`).toBeLessThan(300);
      expect(await audits(), route).toBe(before + 1);
    });
  }
});

describe('ADM-05 the change and its audit row commit together', () => {
  const failNextCommit = () =>
    ctx.connection.db.admin().command({ configureFailPoint: 'failCommand', mode: { times: 1 }, data: { failCommands: ['commitTransaction'], errorCode: 2 } });

  it('a failed commit on a settings save leaves neither the change nor its audit row', async () => {
    const current = (await send('get', '/settings/booking')).body;
    const { timezone, slotGranularityMinutes, ...rest } = current;
    expect(timezone && slotGranularityMinutes).toBeTruthy();
    const before = await audits();
    await failNextCommit();
    const res = await send('put', '/settings/booking', { ...rest, ownerHoldMinutes: 30 });
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect((await send('get', '/settings/booking')).body).toMatchObject({ ownerHoldMinutes: 20, version: current.version });
    expect(await audits()).toBe(before);
  });

  it('a failed commit on a new service leaves neither the service nor its audit row', async () => {
    const before = await audits();
    await failNextCommit();
    const res = await send('post', '/services', { name: 'Silk Press', group: 'cutting', durationMinutes: 60, bufferAfterMinutes: 15 });
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(await ctx.models.Service.countDocuments({ name: 'Silk Press' })).toBe(0);
    expect(await audits()).toBe(before);
  });

  it('a failed commit on the hours leaves all seven days and no audit row', async () => {
    const week = await hoursWeek();
    const before = await audits();
    await failNextCommit();
    const res = await send('put', '/opening-hours', { days: week.days.map((d) => (d.weekday === 3 ? { weekday: 3, intervals: [] } : d)), version: week.version });
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(await hoursWeek()).toEqual(week);
    expect(await audits()).toBe(before);
  });
});

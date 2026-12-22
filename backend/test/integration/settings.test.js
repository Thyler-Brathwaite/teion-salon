// B6B-G/H (ADM-01, ADM-04, ADM-12, ADM-13, ADM-17): booking settings and opening hours.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp, OWNER } from '../support/buildApp.js';
import { bookingHttp } from '../support/bookingHttp.js';
import { startDb } from '../support/db.js';
import { seedFixtures, clerkIdOf } from '../support/seed.js';
import { T0 } from '../support/fixtures.js';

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

const owner = (method, path) => request(app)[method](`/api/v1/admin${path}`).set('x-test-user', OWNER);
const getSettings = async () => (await owner('get', '/settings/booking')).body;
// The settings without the fields a PUT may not send
const editable = (settings) => Object.fromEntries(Object.entries(settings).filter(([key]) => !['timezone', 'slotGranularityMinutes', 'version'].includes(key)));

describe('booking settings (ADM-12, ADM-04)', () => {
  it('GET returns every field with its version', async () => {
    const res = await owner('get', '/settings/booking');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      timezone: 'America/Port_of_Spain',
      slotGranularityMinutes: 15,
      startIncrementMinutes: 30,
      minNoticeMinutes: 720,
      horizonMonths: 3,
      maxUpcomingPerClient: 3,
      defaultBufferMinutes: 15,
      cancellationPolicy: { afterBookingHours: 48, beforeAppointmentHours: 48, lateBehavior: 'block' },
      standbyRemoveBeforeHours: 48,
      maxActiveStandbyPerClient: 3,
      ownerHoldMinutes: 20,
      salonPhone: '(868) 752-3174',
      remindersEnabled: true,
      version: 1,
    });
  });

  it('PUT saves, bumps the version and audits the changed field with before and after', async () => {
    const current = await getSettings();
    const res = await owner('put', '/settings/booking').send({ ...editable(current), minNoticeMinutes: 1440, version: current.version });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ minNoticeMinutes: 1440, version: current.version + 1 });
    const audits = await ctx.models.AuditLog.find({ entityType: 'settings' }).lean();
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ action: 'settings.updated', changes: { minNoticeMinutes: [720, 1440] } });
  });

  it('ADM-27 reminders: false is stored and audited; a PUT without the field is 400', async () => {
    const current = await getSettings();
    expect(current.remindersEnabled).toBe(true);
    const res = await owner('put', '/settings/booking').send({ ...editable(current), remindersEnabled: false, version: current.version });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.remindersEnabled).toBe(false);
    expect((await ctx.models.BookingSettings.findById('booking').lean()).remindersEnabled).toBe(false);
    const [audit] = await ctx.models.AuditLog.find({ entityType: 'settings' }).lean();
    expect(audit).toMatchObject({ action: 'settings.updated' });
    expect(audit.changes.remindersEnabled[1]).toBe(false);

    const { remindersEnabled: _, ...without } = editable(await getSettings());
    expect((await owner('put', '/settings/booking').send({ ...without, version: current.version + 1 })).status).toBe(400);
  });

  it('timezone and slotGranularityMinutes are refused', async () => {
    const current = await getSettings();
    for (const extra of [{ timezone: 'UTC' }, { slotGranularityMinutes: 30 }]) {
      expect((await owner('put', '/settings/booking').send({ ...editable(current), ...extra, version: current.version })).status).toBe(400);
    }
  });

  const outOfRange = [
    { startIncrementMinutes: 20 },
    // Final review: start times count from midnight UTC, so only steps that divide an hour keep 09:00 and stay put
    { startIncrementMinutes: 45 },
    { startIncrementMinutes: 75 },
    { startIncrementMinutes: 90 },
    { startIncrementMinutes: 120 },
    { startIncrementMinutes: 135 },
    { minNoticeMinutes: -1 },
    { minNoticeMinutes: 10_081 },
    { horizonMonths: 0 },
    { horizonMonths: 13 },
    { maxUpcomingPerClient: 0 },
    { maxUpcomingPerClient: 11 },
    { defaultBufferMinutes: 10 },
    { defaultBufferMinutes: 135 },
    { cancellationPolicy: { afterBookingHours: 169, beforeAppointmentHours: 48, lateBehavior: 'block' } },
    { cancellationPolicy: { afterBookingHours: 48, beforeAppointmentHours: -1, lateBehavior: 'block' } },
    { cancellationPolicy: { afterBookingHours: 48, beforeAppointmentHours: 48, lateBehavior: 'allow' } },
    { standbyRemoveBeforeHours: 169 },
    { maxActiveStandbyPerClient: 11 },
    { ownerHoldMinutes: 4 },
    { ownerHoldMinutes: 61 },
    { salonPhone: 'call me' },
    // ADM-27
    { remindersEnabled: 'no' },
  ];
  for (const change of outOfRange) {
    it(`${JSON.stringify(change)} is 400`, async () => {
      const current = await getSettings();
      expect((await owner('put', '/settings/booking').send({ ...editable(current), ...change, version: current.version })).status).toBe(400);
    });
  }

  it('ADM-04 two PUTs with the same version: one 200, one 409', async () => {
    const current = await getSettings();
    const body = { ...editable(current), ownerHoldMinutes: 30, version: current.version };
    const [a, b] = await Promise.all([owner('put', '/settings/booking').send(body), owner('put', '/settings/booking').send({ ...body, ownerHoldMinutes: 25 })]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect([a, b].find((r) => r.status === 409).body.error.code).toBe('VERSION_CONFLICT');
  });
});

const SEED_WEEK = [
  { weekday: 0, intervals: [] },
  { weekday: 1, intervals: [{ start: '09:00', end: '17:00' }] },
  { weekday: 2, intervals: [] },
  { weekday: 3, intervals: [{ start: '09:00', end: '17:00' }] },
  { weekday: 4, intervals: [{ start: '09:00', end: '17:00' }] },
  { weekday: 5, intervals: [{ start: '09:00', end: '17:00' }] },
  { weekday: 6, intervals: [{ start: '09:00', end: '17:00' }] },
];
const withDay = (weekday, intervals) => SEED_WEEK.map((d) => (d.weekday === weekday ? { weekday, intervals } : d));

describe('opening hours (ADM-13)', () => {
  it('GET returns the seven days and one version', async () => {
    const res = await owner('get', '/opening-hours');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ days: SEED_WEEK, version: 1 });
  });

  it('PUT saves a day with a break; GET /salon shows it at once', async () => {
    const days = withDay(3, [{ start: '09:00', end: '12:00' }, { start: '13:00', end: '17:00' }]);
    const res = await owner('put', '/opening-hours').send({ days, version: 1 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ days, version: 2, appointmentsOutsideNewHours: [] });
    const salon = await request(app).get('/api/v1/salon');
    expect(salon.body.hours.find((d) => d.weekday === 3).intervals).toEqual([{ start: '09:00', end: '12:00' }, { start: '13:00', end: '17:00' }]);
    const audits = await ctx.models.AuditLog.find({ entityType: 'openingHours' }).lean();
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ action: 'openingHours.updated', changes: { weekdays: [3] } });
  });

  const bad = [
    ['six days', SEED_WEEK.slice(0, 6)],
    ['a weekday twice', [...SEED_WEEK.slice(0, 6), { weekday: 1, intervals: [] }]],
    ['off the grid', withDay(3, [{ start: '09:10', end: '17:00' }])],
    ['start not before end', withDay(3, [{ start: '17:00', end: '09:00' }])],
    ['overlapping', withDay(3, [{ start: '09:00', end: '13:00' }, { start: '12:00', end: '17:00' }])],
    ['touching', withDay(3, [{ start: '09:00', end: '12:00' }, { start: '12:00', end: '17:00' }])],
    ['unsorted', withDay(3, [{ start: '13:00', end: '17:00' }, { start: '09:00', end: '12:00' }])],
    ['past midnight', withDay(3, [{ start: '22:00', end: '24:15' }])],
  ];
  for (const [name, days] of bad) {
    it(`${name} is 400`, async () => {
      expect((await owner('put', '/opening-hours').send({ days, version: 1 })).status).toBe(400);
    });
  }

  it('24:00 is accepted as an end', async () => {
    expect((await owner('put', '/opening-hours').send({ days: withDay(3, [{ start: '20:00', end: '24:00' }]), version: 1 })).status).toBe(200);
  });

  it('ADM-13c a stale version is 409 and leaves all seven days unchanged', async () => {
    expect((await owner('put', '/opening-hours').send({ days: withDay(3, []), version: 1 })).status).toBe(200);
    const stale = await owner('put', '/opening-hours').send({ days: withDay(4, []), version: 1 });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
    expect((await owner('get', '/opening-hours')).body).toEqual({ days: withDay(3, []), version: 2 });
  });

  it('ADM-01 lists upcoming appointments now outside the hours; they stay confirmed', async () => {
    const booked = await http.ownerBook('RET', 'STY', '2026-11-05T15:30'); // Thu 15:30–16:30, buffer to 16:45
    expect(booked.status, JSON.stringify(booked.body)).toBe(201);
    const res = await owner('put', '/opening-hours').send({ days: withDay(4, [{ start: '09:00', end: '15:00' }]), version: 1 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.appointmentsOutsideNewHours.map((a) => a.id)).toEqual([booked.body.id]);
    expect(res.body.appointmentsOutsideNewHours[0]).toMatchObject({ status: 'confirmed', client: { id: String(fx.clients.RET._id) } });
    expect((await owner('get', `/appointments/${booked.body.id}`)).body.status).toBe('confirmed');
  });
});

describe('the public site sees changes at once (ADM-17)', () => {
  const month = () => request(app).get(`/api/v1/availability/month?serviceId=${fx.services.STY._id}&month=2026-11`).set('x-test-user', clerkIdOf('RET'));
  const wed11 = (body) => body.days.find((d) => d.date === '2026-11-11').state;

  it('closing Wednesdays changes the cached month', async () => {
    expect(wed11((await month()).body)).not.toBe('closed');
    expect((await owner('put', '/opening-hours').send({ days: withDay(3, []), version: 1 })).status).toBe(200);
    expect(wed11((await month()).body)).toBe('closed');
  });

  it('a longer notice changes the cached day view', async () => {
    const day = () => request(app).get(`/api/v1/availability/day?serviceId=${fx.services.STY._id}&date=2026-11-04`).set('x-test-user', clerkIdOf('RET'));
    expect((await day()).body.startTimes.length).toBeGreaterThan(0);
    await month();
    const current = await getSettings();
    // Three days' notice: nothing on Wed 4 Nov any more
    expect((await owner('put', '/settings/booking').send({ ...editable(current), minNoticeMinutes: 4320, version: current.version })).status).toBe(200);
    expect((await day()).body.startTimes).toEqual([]);
    expect(wed11((await month()).body)).not.toBe('closed');
    expect((await month()).body.days.find((d) => d.date === '2026-11-04').state).not.toBe('available');
  });
});

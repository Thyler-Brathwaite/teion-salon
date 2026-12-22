import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp } from '../support/buildApp.js';
import { startDb } from '../support/db.js';
import { seedFixtures } from '../support/seed.js';
import { expectError } from '../support/bookingHttp.js';
import { T0, MINUTE, HOUR, tt } from '../support/fixtures.js';

// B6a public reads (04 §9, 08 §16): GET /salon and GET /services, no sign-in.
let ctx;
let fx;
let app;

beforeAll(async () => {
  ctx = await startDb();
});
afterAll(async () => {
  await ctx?.stop();
});
beforeEach(async () => {
  await ctx.reset();
  fx = await seedFixtures(ctx.models);
  const { Service } = ctx.models;
  await Service.create({ slug: 'consultation', name: 'Consultation', kind: 'consultation', durationMinutes: 30, bufferAfterMinutes: 0, priceCents: 0, displayOrder: 9 });
  await Service.create({ slug: 'off', name: 'Off', active: false, durationMinutes: 60, bufferAfterMinutes: 15, displayOrder: 5 });
  ({ app } = await buildBookingApp(ctx, { clock: createFixedClock(T0) }));
});

const get = (path) => request(app).get(`/api/v1${path}`);
const closure = (startAt, endAt, fields = {}) => ctx.models.Closure.create({ startAt, endAt, ...fields });
const NINE_TO_FIVE = [{ start: '09:00', end: '17:00' }];

describe('GET /salon', () => {
  it('SAL-01: anyone gets the salon details, hours and upcoming closures, never the private reason', async () => {
    await closure(tt('2026-11-04T13:00'), tt('2026-11-04T15:00'), { publicLabel: 'Staff training', reason: 'dentist' });
    const res = await get('/salon');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      name: "Teion's Salon",
      phone: '(868) 752-3174',
      address: { line: 'Goodwill Road', locality: 'Enterprise', country: 'TT', plusCode: 'GJF6+9HQ' },
      timezone: 'America/Port_of_Spain',
      hours: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, intervals: weekday === 0 || weekday === 2 ? [] : NINE_TO_FIVE })),
      closures: [{ startAt: '2026-11-04T17:00:00.000Z', endAt: '2026-11-04T19:00:00.000Z', publicLabel: 'Staff training' }],
    });
    expect(JSON.stringify(res.body)).not.toContain('dentist');
    expect(res.headers['cache-control']).toBe('public, max-age=60');
  });

  it('SAL-02: a closure that has ended is not listed', async () => {
    await closure(new Date(T0.getTime() - 2 * HOUR), new Date(T0.getTime() - MINUTE));
    expect((await get('/salon')).body.closures).toEqual([]);
  });

  it('★SAL-05: a closure in progress (Teion closes early today) is listed', async () => {
    await closure(new Date(T0.getTime() - HOUR), new Date(T0.getTime() + HOUR));
    const { closures } = (await get('/salon')).body;
    expect(closures).toEqual([{ startAt: new Date(T0.getTime() - HOUR).toISOString(), endAt: new Date(T0.getTime() + HOUR).toISOString(), publicLabel: '' }]);
  });

  it('SAL-03: unknown query keys are refused', async () => {
    expectError(await get('/salon?x=1'), 400, 'VALIDATION_FAILED');
  });
});

describe('GET /services', () => {
  it('SVC-01: lists active services in display order with the public fields only', async () => {
    const res = await get('/services');
    expect(res.status).toBe(200);
    expect(res.body.data.map((s) => s.name)).toEqual(['Service STY', 'Service WIG', 'Service MKO', 'Service Z60', 'Consultation']);
    for (const item of res.body.data) {
      expect(Object.keys(item).sort()).toEqual(['consultation', 'currency', 'description', 'durationMinutes', 'extrasNote', 'group', 'id', 'kind', 'name', 'priceCents', 'priceType', 'questions', 'shortestMinutes']);
    }
    expect(res.headers['cache-control']).toBe('public, max-age=60');
  });

  it('SVC-02: filters by kind, and refuses an unknown kind', async () => {
    expect((await get('/services?kind=consultation')).body.data.map((s) => s.name)).toEqual(['Consultation']);
    expect((await get('/services?kind=service')).body.data.map((s) => s.kind)).toEqual(['service', 'service', 'service', 'service']);
    expectError(await get('/services?kind=other'), 400, 'VALIDATION_FAILED');
  });

  it('Review Focus 5: an empty kind, a repeated kind or an unknown key is refused, never ignored', async () => {
    for (const query of ['kind=', 'kind=service&kind=consultation', 'sort=name']) {
      expectError(await get(`/services?${query}`), 400, 'VALIDATION_FAILED');
    }
  });

  it('SVC-03: a missing price is null, and a free consultation is 0', async () => {
    await ctx.models.Service.updateOne({ _id: fx.services.Z60._id }, { priceCents: null });
    const byName = Object.fromEntries((await get('/services')).body.data.map((s) => [s.name, s]));
    expect(byName['Service Z60'].priceCents).toBeNull();
    expect(byName.Consultation.priceCents).toBe(0);
  });
});

describe('GET /services, pricing part 1 fields', () => {
  it('★SVC-08: returns the new fields for every active service, in display order; archived services are absent', async () => {
    const { Service } = ctx.models;
    await Service.create({ slug: 'roots', name: 'Roots touch-up', group: 'colour', durationMinutes: 180, shortestMinutes: 120, bufferAfterMinutes: 15, priceCents: 35000, priceType: 'from', consultation: 'required', questions: ['thickness'], extrasNote: 'Toning is extra.', displayOrder: 10 });
    await Service.create({ slug: 'gone', name: 'Gone', group: 'cutting', durationMinutes: 60, bufferAfterMinutes: 15, active: false, archivedAt: T0, displayOrder: 11 });
    const res = await get('/services');
    expect(res.body.data.map((s) => s.name)).toEqual(['Service STY', 'Service WIG', 'Service MKO', 'Service Z60', 'Consultation', 'Roots touch-up']);
    expect(res.body.data.at(-1)).toMatchObject({ group: 'colour', shortestMinutes: 120, priceType: 'from', consultation: 'required', questions: ['thickness'], extrasNote: 'Toning is extra.' });
    // Old rows read as today
    expect(res.body.data[0]).toMatchObject({ group: null, shortestMinutes: null, priceType: 'fixed', consultation: 'none', questions: [], extrasNote: '' });
  });
});

describe('public reads with a bad token', () => {
  it('★SAL-04: an invalid Bearer token still gets 200 (the public routes never read it)', async () => {
    for (const path of ['/salon', '/services']) {
      const res = await get(path).set('Authorization', 'Bearer not-a-real-token');
      expect(res.status, path).toBe(200);
    }
  });
});

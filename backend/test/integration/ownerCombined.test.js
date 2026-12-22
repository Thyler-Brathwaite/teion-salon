import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import mongoose from 'mongoose';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp, OWNER } from '../support/buildApp.js';
import { startDb } from '../support/db.js';
import { seedFixtures, clerkIdOf } from '../support/seed.js';
import { expectError } from '../support/bookingHttp.js';
import { SALON_SERVICES } from '../../src/domain/settings.js';
import { T0, tt } from '../support/fixtures.js';

// Pricing part 1, Task 6 (P1-I): Teion books several services as one block, with
// a length he may set. The engine still books one block.
let ctx;
let fx;
let app;
let svc;

beforeAll(async () => {
  ctx = await startDb();
});
afterAll(async () => {
  await ctx?.stop();
});
beforeEach(async () => {
  await ctx.reset();
  fx = await seedFixtures(ctx.models);
  await ctx.models.Service.insertMany(SALON_SERVICES);
  svc = Object.fromEntries((await ctx.models.Service.find({ slug: mongoose.trusted({ $in: SALON_SERVICES.map((s) => s.slug) }) }).lean()).map((s) => [s.slug, s]));
  ({ app } = await buildBookingApp(ctx, { clock: createFixedClock(T0) }));
});

const API = '/api/v1';
const ids = (...slugs) => slugs.map((slug) => String(svc[slug]._id));
const PAIR = ['sew-in-leave-out', 'colour-short'];

const ownerBook = (slugs, localStart, extra = {}) =>
  request(app)
    .post(`${API}/admin/appointments`)
    .set('x-test-user', OWNER)
    .set('Idempotency-Key', randomUUID())
    .send({ clientId: String(fx.clients.RET._id), serviceIds: ids(...slugs), startAt: tt(localStart).toISOString(), notifyClient: true, ...extra });

const clientBook = (slug, localStart, extra = {}, name = 'RET2') =>
  request(app)
    .post(`${API}/me/appointments`)
    .set('x-test-user', clerkIdOf(name))
    .set('Idempotency-Key', randomUUID())
    .send({ serviceId: String(svc[slug]._id), startAt: tt(localStart).toISOString(), ...extra });

const claimTimes = async () => (await ctx.models.SlotClaim.find().sort({ slotStart: 1 }).lean()).map((c) => c.slotStart.getTime());
const granules = (fromLocal, toLocal) => {
  const out = [];
  for (let t = tt(fromLocal).getTime(); t < tt(toLocal).getTime(); t += 15 * 60_000) out.push(t);
  return out;
};

describe('the owner books several services (P1-I)', () => {
  it('★BKG-26: two services make one block of their summed length plus the largest gap', async () => {
    const res = await ownerBook(PAIR, '2026-11-04T09:00');
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({ lengthMinutes: 300, lengthSetByOwner: false, bufferAfterMinutes: 15, endAt: tt('2026-11-04T14:00').toISOString(), blockEndAt: tt('2026-11-04T14:15').toISOString() });
    expect(res.body.services.map((s) => s.name)).toEqual(['Sew-in with leave-out', 'Short hair colour']);
    expect(res.body.service.name).toBe('Sew-in with leave-out');
    expect(await claimTimes()).toEqual(granules('2026-11-04T09:00', '2026-11-04T14:15'));

    // The client's view lists both
    const mine = await request(app).get(`${API}/me/appointments/${res.body.id}`).set('x-test-user', clerkIdOf('RET'));
    expect(mine.body.services.map((s) => s.name)).toEqual(['Sew-in with leave-out', 'Short hair colour']);
  });

  it('★BKG-27: a length Teion sets replaces the sum; bad lengths and lists are refused', async () => {
    const res = await ownerBook(PAIR, '2026-11-04T09:00', { lengthMinutes: 240 });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({ lengthMinutes: 240, lengthSetByOwner: true, endAt: tt('2026-11-04T13:00').toISOString(), blockEndAt: tt('2026-11-04T13:15').toISOString() });
    for (const lengthMinutes of [50, 0, 735]) expectError(await ownerBook(PAIR, '2026-11-05T09:00', { lengthMinutes }), 400, 'VALIDATION_FAILED');
    const five = ['sew-in-leave-out', 'colour-short', 'cut-short', 'wig-installation', 'balayage'];
    expectError(await ownerBook(five, '2026-11-05T09:00'), 400, 'VALIDATION_FAILED');
    expectError(await ownerBook(['cut-short', 'cut-short'], '2026-11-05T09:00'), 400, 'VALIDATION_FAILED');
    expectError(await ownerBook([], '2026-11-05T09:00'), 400, 'VALIDATION_FAILED');
    // serviceId and serviceIds together, or neither
    expectError(await ownerBook(PAIR, '2026-11-05T09:00', { serviceId: ids('cut-short')[0] }), 400, 'VALIDATION_FAILED');
    const neither = await request(app).post(`${API}/admin/appointments`).set('x-test-user', OWNER).set('Idempotency-Key', randomUUID())
      .send({ clientId: String(fx.clients.RET._id), startAt: tt('2026-11-05T09:00').toISOString(), notifyClient: true });
    expectError(neither, 400, 'VALIDATION_FAILED');
  });

  // Fresh review, Important 1: the consultation's 20 minutes put the sum off the grid
  it('BKG-26b: a consultation with another service books; the gap grows so the block ends on the 15-minute grid', async () => {
    const res = await ownerBook(['consultation', 'cut-short'], '2026-11-04T09:00');
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    // 20 + 120 = 140 ends 11:20; the largest gap (15) would end the block 11:35, so it grows to 25 and ends 11:45
    expect(res.body).toMatchObject({ lengthMinutes: 140, bufferAfterMinutes: 25, endAt: tt('2026-11-04T11:20').toISOString(), blockEndAt: tt('2026-11-04T11:45').toISOString() });
    expect(await claimTimes()).toEqual(granules('2026-11-04T09:00', '2026-11-04T11:45'));
  });

  it('★BKG-28: a client cannot book inside the longer block', async () => {
    expect((await ownerBook(PAIR, '2026-11-04T09:00')).status).toBe(201);
    expectError(await clientBook('cut-short', '2026-11-04T12:00'), 409, 'SLOT_UNAVAILABLE');
    expect((await clientBook('cut-short', '2026-11-04T14:30')).status).toBe(201);
  });

  it('★BKG-29: a length past the opening hours needs an override with a reason; an overlap never passes', async () => {
    expectError(await ownerBook(PAIR, '2026-11-04T09:00', { lengthMinutes: 600 }), 422, 'OUTSIDE_OPENING_HOURS');
    const overrides = [{ rule: 'OUTSIDE_OPENING_HOURS', reason: 'Wedding day' }];
    const res = await ownerBook(PAIR, '2026-11-04T09:00', { lengthMinutes: 600, overrides });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const row = await ctx.models.AuditLog.findOne({ action: 'appointment.create' }).lean();
    expect(row.changes.policyOverrides).toEqual(overrides);
    expectError(await ownerBook(['cut-short'], '2026-11-04T15:00', { lengthMinutes: 60, overrides }), 409, 'SLOT_UNAVAILABLE');
  });

  it('★BKG-30: clients cannot send serviceIds or a length; the owner can still send one serviceId', async () => {
    expectError(await clientBook('cut-short', '2026-11-04T09:00', { serviceIds: ids('cut-short') }), 400, 'VALIDATION_FAILED');
    expectError(await clientBook('cut-short', '2026-11-04T09:00', { lengthMinutes: 60 }), 400, 'VALIDATION_FAILED');
    const one = await request(app).post(`${API}/admin/appointments`).set('x-test-user', OWNER).set('Idempotency-Key', randomUUID())
      .send({ clientId: String(fx.clients.RET._id), serviceId: ids('cut-short')[0], startAt: tt('2026-11-04T09:00').toISOString(), notifyClient: false });
    expect(one.status, JSON.stringify(one.body)).toBe(201);
    expect(one.body).toMatchObject({ lengthMinutes: 120, lengthSetByOwner: false });
    expect(one.body.services.map((s) => s.name)).toEqual(['Short cut and style']);
  });

  it('the owner may record the answers of any of the services; one none of them asks is refused', async () => {
    expect((await ownerBook(PAIR, '2026-11-04T09:00', { hair: { bundles: 4, thickness: 'thick' } })).status).toBe(201);
    expectError(await ownerBook(PAIR, '2026-11-05T09:00', { hair: { length: 'long' } }), 400, 'VALIDATION_FAILED');
  });

  it('an old appointment reads as its one service with its own length', async () => {
    const s = fx.services.STY;
    const { insertedId } = await ctx.models.Appointment.collection.insertOne({
      clientId: fx.clients.RET._id, resourceId: 'teion',
      service: { serviceId: s._id, name: s.name, durationMinutes: 60, bufferAfterMinutes: 15, priceCents: 25000, currency: 'TTD', kind: 'service', serviceVersion: 1 },
      startAt: tt('2026-11-04T10:00'), endAt: tt('2026-11-04T11:00'), blockEndAt: tt('2026-11-04T11:15'), salonDate: '2026-11-04', timezone: 'America/Port_of_Spain',
      status: 'confirmed', source: 'customer', createdBy: { actorType: 'client', clerkUserId: clerkIdOf('RET') }, policyOverrides: [], rescheduleHistory: [], createdAt: T0, updatedAt: T0,
    });
    const res = await request(app).get(`${API}/admin/appointments/${insertedId}`).set('x-test-user', OWNER);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ lengthMinutes: 60, lengthSetByOwner: false });
    expect(res.body.services.map((x) => x.name)).toEqual([s.name]);
    const doc = await ctx.models.Appointment.findById(insertedId);
    expect(doc.extraServices).toEqual([]);
  });
});

describe("the owner's day view for a combination (AVL-17)", () => {
  const free = (body) => body.starts.filter((s) => s.blockedBy.length === 0).map((s) => s.localTime);
  const day = (query) => request(app).get(`${API}/admin/availability/day?date=2026-11-04&${query}`).set('x-test-user', OWNER);

  it('★AVL-17: offers the starts whose whole block fits, and none for 10 hours on a 9–5 day', async () => {
    const res = await day(`serviceIds=${ids(...PAIR).join(',')}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.service).toMatchObject({ durationMinutes: 300, bufferAfterMinutes: 15 });
    expect(free(res.body)).toEqual(['09:00', '09:15', '09:30', '09:45', '10:00', '10:15', '10:30', '10:45', '11:00', '11:15', '11:30', '11:45']);
    expect(free((await day(`serviceIds=${ids(...PAIR).join(',')}&lengthMinutes=600`)).body)).toEqual([]);
    expect(free((await day(`serviceIds=${ids(...PAIR).join(',')}&lengthMinutes=60`)).body)).toContain('15:45');
  });

  it('AVL-17c: a consultation with another service is offered with the gap that ends its block on the grid', async () => {
    const res = await day(`serviceIds=${ids('consultation', 'cut-short').join(',')}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.service).toMatchObject({ durationMinutes: 140, bufferAfterMinutes: 25 });
    // 165 minutes from 14:15 ends 17:00
    expect(free(res.body).at(-1)).toBe('14:15');
  });

  it('refuses a bad list or length, and both serviceId and serviceIds', async () => {
    for (const q of [`serviceIds=${ids('cut-short', 'cut-short').join(',')}`, `serviceIds=${ids(...PAIR).join(',')}&lengthMinutes=50`, `serviceIds=nope`, `serviceId=${ids('cut-short')[0]}&serviceIds=${ids('cut-short')[0]}`, 'lengthMinutes=60']) {
      expectError(await day(q), 400, 'VALIDATION_FAILED');
    }
  });
});

describe("the owner's next openings and service list for a combination (Task 14)", () => {
  it('AVL-17b: next openings take serviceIds and a length, and skip starts the whole block does not fit', async () => {
    const next = (q) => request(app).get(`${API}/admin/availability/next?${q}`).set('x-test-user', OWNER)
    const res = await next(`serviceIds=${ids(...PAIR).join(',')}&count=3&from=${encodeURIComponent(tt('2026-11-04T11:00').toISOString())}`)
    expect(res.status, JSON.stringify(res.body)).toBe(200)
    // 300 + 15 from 11:30 would end 16:45; from 12:00 it would end 17:15, so Wednesday ends at 11:30
    expect(res.body.starts.map((s) => `${s.date} ${s.localTime}`)).toEqual(['2026-11-04 11:00', '2026-11-04 11:30', '2026-11-05 09:00'])
    const long = await next(`serviceIds=${ids(...PAIR).join(',')}&lengthMinutes=600&count=3`)
    expect(long.body.starts).toEqual([])
    expectError(await next(`serviceId=${ids('cut-short')[0]}&serviceIds=${ids('cut-short')[0]}`), 400, 'VALIDATION_FAILED')
  })

  it("GET /admin/services carries each service's group and pricing fields", async () => {
    const res = await request(app).get(`${API}/admin/services`).set('x-test-user', OWNER)
    const balayage = res.body.data.find((s) => s.slug === 'balayage')
    expect(balayage).toMatchObject({ group: 'colour', priceType: 'consultation', shortestMinutes: 240, consultation: 'required', questions: ['length', 'thickness'], extrasNote: '' })
  })
});

describe('rescheduling a combination (RSC-08)', () => {
  it('★RSC-08: keeps the held length and gap, even after the services change, and moves every claim', async () => {
    const booked = await ownerBook(PAIR, '2026-11-04T09:00', { lengthMinutes: 240 });
    expect(booked.status).toBe(201);
    await ctx.models.Service.updateOne({ _id: svc['sew-in-leave-out']._id }, { durationMinutes: 180, bufferAfterMinutes: 30 });
    const res = await request(app)
      .post(`${API}/admin/appointments/${booked.body.id}/reschedule`)
      .set('x-test-user', OWNER)
      .set('Idempotency-Key', randomUUID())
      .send({ startAt: tt('2026-11-05T09:00').toISOString(), notifyClient: false });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ lengthMinutes: 240, endAt: tt('2026-11-05T13:00').toISOString(), blockEndAt: tt('2026-11-05T13:15').toISOString() });
    expect(await claimTimes()).toEqual(granules('2026-11-05T09:00', '2026-11-05T13:15'));
  });
});

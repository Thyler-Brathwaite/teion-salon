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
import { T0, tt, FRI } from '../support/fixtures.js';

// Pricing part 1 (plan Tasks 4–5): the consultation rule, hair answers and
// "What's it for?", over HTTP on Teion's list.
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
const book = (slug, localStart, extra = {}, { user = clerkIdOf('RET'), key = randomUUID() } = {}) =>
  request(app)
    .post(`${API}/me/appointments`)
    .set('x-test-user', user)
    .set('Idempotency-Key', key)
    .send({ serviceId: String(svc[slug]._id), startAt: tt(localStart).toISOString(), ...extra });

const ownerBook = (slug, localStart, extra = {}) =>
  request(app)
    .post(`${API}/admin/appointments`)
    .set('x-test-user', OWNER)
    .set('Idempotency-Key', randomUUID())
    .send({ clientId: String(fx.clients.RET._id), serviceId: String(svc[slug]._id), startAt: tt(localStart).toISOString(), notifyClient: false, ...extra });

describe('the consultation rule (P1-F)', () => {
  it('★BKG-21: a client booking a service that needs a consultation gets 403 CONSULTATION_REQUIRED, with nothing written', async () => {
    for (const [slug, group] of [['roots-touch-up', 'colour'], ['wedding-salon', 'weddings'], ['virgin-relaxer', 'relaxer']]) {
      const res = await book(slug, '2026-11-04T09:00');
      expectError(res, 403, 'CONSULTATION_REQUIRED');
      expect(res.body.error.details).toEqual({ group, phone: '(868) 752-3174' });
    }
    expect(await ctx.models.SlotClaim.countDocuments()).toBe(0);
    expect(await ctx.models.Outbox.countDocuments()).toBe(0);
    expect(await ctx.models.Appointment.countDocuments()).toBe(0);
  });

  it('BKG-21: recommended and no-consultation services book online', async () => {
    expect((await book('relaxer-root-touch-up', '2026-11-04T09:00')).status).toBe(201);
    expect((await book('sew-in-leave-out', '2026-11-05T09:00', { hair: { bundles: 3 } })).status).toBe(201);
  });

  it('★BKG-22: the owner books services that need a consultation', async () => {
    expect((await ownerBook('roots-touch-up', '2026-11-04T09:00')).status).toBe(201);
    expect((await ownerBook('wedding-home', '2026-11-05T09:00')).status).toBe(201);
  });

  it('★SBY-15: a client cannot join standby for a service that needs a consultation; the owner can add one', async () => {
    const join = await request(app)
      .post(`${API}/me/standby`)
      .set('x-test-user', clerkIdOf('RET'))
      .set('Idempotency-Key', randomUUID())
      .send({ serviceId: String(svc.balayage._id), preferredDate: FRI });
    expectError(join, 403, 'CONSULTATION_REQUIRED');
    expect(join.body.error.details).toEqual({ group: 'colour', phone: '(868) 752-3174' });
    const add = await request(app)
      .post(`${API}/admin/standby`)
      .set('x-test-user', OWNER)
      .set('Idempotency-Key', randomUUID())
      .send({ clientId: String(fx.clients.RET._id), serviceId: String(svc.balayage._id), preferredDate: FRI });
    expect(add.status, JSON.stringify(add.body)).toBe(201);
  });
});

const paths = (res) => (res.body.error?.details?.fields ?? []).map((f) => f.path);
const bad = (res, path) => {
  expectError(res, 400, 'VALIDATION_FAILED');
  if (path) expect(paths(res)).toContain(path);
};

describe('hair answers (P1-H)', () => {
  it('★BKG-23: a client answers every question the service asks, and only those', async () => {
    bad(await book('keratin-medium', '2026-11-04T09:00'), 'hair.thickness');
    expect((await book('keratin-medium', '2026-11-04T09:00', { hair: { thickness: 'thick' } })).status).toBe(201);
    bad(await book('cut-medium-long', '2026-11-05T09:00', { hair: { length: 'long', bundles: 4 } }), 'hair.bundles');
    bad(await book('cut-medium-long', '2026-11-05T09:00', { hair: { length: 'long', thickness: 'huge' } }), 'hair.thickness');
    expect((await book('cut-medium-long', '2026-11-05T09:00', { hair: { length: 'long' } })).status).toBe(201);
    const sewIn = await book('sew-in-leave-out', '2026-11-06T09:00', { hair: { bundles: 6 } });
    expect(sewIn.status, JSON.stringify(sewIn.body)).toBe(201);
    expect(sewIn.body.hair).toEqual({ bundles: 6 });
    bad(await book('sew-in-leave-out', '2026-11-07T09:00', { hair: { bundles: 7 } }), 'hair.bundles');
    bad(await book('sew-in-leave-out', '2026-11-07T09:00', { hair: { colour: 'red' } }));
  });

  it('BKG-23: the owner may leave the answers out, or record them', async () => {
    expect((await ownerBook('highlights-full', '2026-11-04T09:00')).status).toBe(201);
    const res = await ownerBook('highlights-full', '2026-11-05T09:00', { hair: { length: 'long', thickness: 'fine' } });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect((await ctx.models.Appointment.findById(res.body.id).lean()).hair).toEqual({ length: 'long', thickness: 'fine' });
    bad(await ownerBook('highlights-full', '2026-11-06T09:00', { hair: { bundles: 4 } }), 'hair.bundles');
  });
});

describe('the snapshot and old rows', () => {
  it('★BKG-24: a new booking snapshots the group, price type and shortest time, and echoes the answers', async () => {
    const res = await book('keratin-medium', '2026-11-04T09:00', { hair: { thickness: 'thick' } });
    expect(res.body.service).toMatchObject({ group: 'keratin', priceType: 'from', shortestMinutes: 180, priceCents: 150000 });
    expect(res.body).toMatchObject({ hair: { thickness: 'thick' }, consultFor: null });
    const stored = await ctx.models.Appointment.findById(res.body.id).lean();
    expect(stored.service).toMatchObject({ group: 'keratin', priceType: 'from', shortestMinutes: 180 });
  });

  it('★BKG-24: an appointment in the old shape reads as one fixed-price service with no answers', async () => {
    const s = fx.services.STY;
    const { insertedId } = await ctx.models.Appointment.collection.insertOne({
      clientId: fx.clients.RET._id,
      resourceId: 'teion',
      service: { serviceId: s._id, name: s.name, durationMinutes: 60, bufferAfterMinutes: 15, priceCents: 25000, currency: 'TTD', kind: 'service', serviceVersion: 1 },
      startAt: tt('2026-11-04T10:00'),
      endAt: tt('2026-11-04T11:00'),
      blockEndAt: tt('2026-11-04T11:15'),
      salonDate: '2026-11-04',
      timezone: 'America/Port_of_Spain',
      status: 'confirmed',
      source: 'customer',
      createdBy: { actorType: 'client', clerkUserId: clerkIdOf('RET') },
      policyOverrides: [],
      rescheduleHistory: [],
      createdAt: T0,
      updatedAt: T0,
    });
    const res = await request(app).get(`${API}/me/appointments/${insertedId}`).set('x-test-user', clerkIdOf('RET'));
    expect(res.status).toBe(200);
    expect(res.body.service).toMatchObject({ priceType: 'fixed', group: null, shortestMinutes: null, priceCents: 25000 });
    expect(res.body).toMatchObject({ hair: null, consultFor: null });
  });

  it('★BKG-25: the same key with different answers is refused; the audit row records only that there are answers', async () => {
    const key = randomUUID();
    expect((await book('keratin-medium', '2026-11-04T09:00', { hair: { thickness: 'thick' } }, { key })).status).toBe(201);
    expectError(await book('keratin-medium', '2026-11-04T09:00', { hair: { thickness: 'fine' } }, { key }), 422, 'IDEMPOTENCY_KEY_REUSED');
    const row = await ctx.models.AuditLog.findOne({ action: 'appointment.create' }).lean();
    expect(row.changes.hair).toBe(true);
    expect(JSON.stringify(row)).not.toContain('thick');
  });
});

describe("what a consultation is for (P1-G)", () => {
  const consult = (consultFor, localStart = '2026-11-04T09:00') => book('consultation', localStart, consultFor === undefined ? {} : { consultFor });

  it('★CNS-13: "Not sure yet", groups with "In one visit?", and no consultFor at all are booked', async () => {
    expect((await consult({ groups: [] })).status).toBe(201);
    expect((await consult({ groups: ['colour', 'extensions'], oneVisit: 'yes' }, '2026-11-04T10:00')).status).toBe(201);
    expect((await consult(undefined, '2026-11-04T11:00')).status).toBe(201);
  });

  it('CNS-13: the shape rules', async () => {
    bad(await consult({ groups: ['colour', 'extensions'] }), 'consultFor.oneVisit');
    bad(await consult({ groups: ['colour'], oneVisit: 'yes' }), 'consultFor.oneVisit');
    bad(await consult({ groups: ['balayage'] }));
    bad(await consult({ groups: ['colour', 'colour'], oneVisit: 'yes' }));
    bad(await consult({ groups: ['colour'], oneVisit: 'maybe' }));
    bad(await consult({ groups: ['colour'], extra: 1 }));
    bad(await consult({ groups: ['colour'], serviceId: String(svc['virgin-relaxer']._id) }), 'consultFor.serviceId');
    bad(await book('cut-short', '2026-11-04T09:00', { consultFor: { groups: ['cutting'] } }), 'consultFor');
    expect(await ctx.models.Appointment.countDocuments()).toBe(0);
  });

  it('★CNS-14: consultFor is stored and echoed; the owner still gets his email', async () => {
    const res = await consult({ groups: ['colour', 'extensions'], oneVisit: 'yes', serviceId: String(svc.balayage._id) });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.consultFor).toEqual({ groups: ['colour', 'extensions'], oneVisit: 'yes', serviceId: String(svc.balayage._id) });
    expect((await ctx.models.Appointment.findById(res.body.id).lean()).consultFor).toMatchObject({ groups: ['colour', 'extensions'], oneVisit: 'yes' });
    expect(await ctx.models.Outbox.countDocuments({ 'recipient.kind': 'owner' })).toBe(1);
    const row = await ctx.models.AuditLog.findOne({ action: 'appointment.create' }).lean();
    expect(row.changes.consultFor).toBe(true);
    const plain = await consult({ groups: [] }, '2026-11-04T10:00');
    expect(plain.body.consultFor).toEqual({ groups: [], oneVisit: null, serviceId: null });
  });
});

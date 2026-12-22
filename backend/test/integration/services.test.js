// B6B-F (ADM-02, ADM-11): the owner's services: list, create, edit, archive and delete.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp, OWNER } from '../support/buildApp.js';
import { bookingHttp } from '../support/bookingHttp.js';
import { startDb } from '../support/db.js';
import { seedFixtures, clerkIdOf } from '../support/seed.js';
import { T0, tt } from '../support/fixtures.js';
import mongoose from 'mongoose';
import { SALON_SERVICES } from '../../src/domain/settings.js';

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
const silk = { name: 'Silk Press', group: 'cutting', description: 'Smooth and shiny.', durationMinutes: 60, bufferAfterMinutes: 15, priceCents: 35_000, displayOrder: 10 };
const create = (body = silk) => owner('post', '/services').send(body);
const auditsFor = (id) => ctx.models.AuditLog.find({ entityType: 'service', entityId: id }).lean();

describe('create and list (ADM-11)', () => {
  it('creates with a slug from the name, version 1, and shows it publicly at once', async () => {
    const res = await create();
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({ slug: 'silk-press', kind: 'service', name: 'Silk Press', durationMinutes: 60, bufferAfterMinutes: 15, priceCents: 35_000, currency: 'TTD', active: true, archivedAt: null, version: 1 });
    expect((await create()).body.slug).toBe('silk-press-2');
    // Marked as the owner's, so the start-up migration never rewrites it (final review)
    expect((await ctx.models.Service.findById(res.body.id).lean()).createdByOwner).toBe(true);
    const pub = await request(app).get('/api/v1/services');
    expect(pub.body.data.map((s) => s.name)).toContain('Silk Press');
    const audits = await auditsFor(res.body.id);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ action: 'service.created' });
  });

  it('the admin list has every service, archived and inactive included, by displayOrder', async () => {
    const res = await owner('get', '/services');
    expect(res.status).toBe(200);
    expect(res.body.data.map((s) => s.slug)).toEqual(['sty', 'wig', 'mko', 'z60', 'arc']);
    expect(res.body.data.find((s) => s.slug === 'arc')).toMatchObject({ active: false, archivedAt: expect.any(String) });
  });
});

describe('validation (ADM-02)', () => {
  const cases = [
    ['durationMinutes', { durationMinutes: 50 }],
    ['bufferAfterMinutes', { bufferAfterMinutes: 10 }],
    ['durationMinutes', { durationMinutes: 0 }],
    ['durationMinutes', { durationMinutes: 495 }],
    ['durationMinutes', { durationMinutes: 480, bufferAfterMinutes: 15 }], // longer than the longest day (8 h)
    ['kind', { kind: 'other' }],
    ['priceCents', { priceCents: -1 }],
    ['priceCents', { priceCents: 12.5 }],
  ];
  for (const [path, change] of cases) {
    it(`${JSON.stringify(change)} is 400 on ${path}`, async () => {
      const res = await create({ ...silk, ...change });
      expect(res.status).toBe(400);
      expect(res.body.error.details.fields.map((f) => f.path)).toContain(path);
    });
  }
  it('priceCents null ("Price on request") and kind consultation are accepted', async () => {
    const { group: _group, ...noGroup } = silk;
    const res = await create({ ...noGroup, priceCents: null, kind: 'consultation' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ priceCents: null, kind: 'consultation' });
  });
});

describe('edit (ADM-11b, ADM-11c)', () => {
  it('a rename keeps the slug, and booked appointments keep their snapshot', async () => {
    const booked = await http.customerBook('RET', 'STY', '2026-11-04T11:00');
    expect(booked.status, JSON.stringify(booked.body)).toBe(201);
    const sty = fx.services.STY;
    const res = await owner('patch', `/services/${sty._id}`).send({ name: 'Signature Style', durationMinutes: 90, priceCents: 1, version: sty.version });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ slug: 'sty', name: 'Signature Style', durationMinutes: 90, version: sty.version + 1 });
    const appt = await owner('get', `/appointments/${booked.body.id}`);
    expect(appt.body.service).toMatchObject({ name: sty.name, durationMinutes: 60, priceCents: sty.priceCents });
    const audit = (await auditsFor(sty._id)).at(-1);
    expect(audit).toMatchObject({ action: 'service.updated' });
    expect(audit.changes.durationMinutes).toEqual([60, 90]);
  });

  // Final review: once the hours shrink below a long service, its price must still be editable
  it('a price change on a service longer than the shortened day still saves', async () => {
    const mko = fx.services.MKO; // 180 + 15 minutes
    const week = (await owner('get', '/opening-hours')).body;
    const short = week.days.map((d) => (d.intervals.length ? { weekday: d.weekday, intervals: [{ start: '09:00', end: '11:00' }] } : d));
    expect((await owner('put', '/opening-hours').send({ days: short, version: week.version })).status).toBe(200);
    const res = await owner('patch', `/services/${mko._id}`).send({ priceCents: 1234, version: mko.version });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.priceCents).toBe(1234);
    // A duration change is still checked
    expect((await owner('patch', `/services/${mko._id}`).send({ durationMinutes: 165, version: res.body.version })).status).toBe(400);
  });

  it('a stale version is 409 and changes nothing', async () => {
    const sty = fx.services.STY;
    expect((await owner('patch', `/services/${sty._id}`).send({ name: 'One', version: sty.version })).status).toBe(200);
    const stale = await owner('patch', `/services/${sty._id}`).send({ name: 'Two', version: sty.version });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
    expect((await ctx.models.Service.findById(sty._id).lean()).name).toBe('One');
  });
});

describe('archive (ADM-11d)', () => {
  it('hides it publicly and from booking; twice is 409', async () => {
    const sty = fx.services.STY;
    const res = await owner('post', `/services/${sty._id}/archive`).send({});
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ active: false, archivedAt: T0.toISOString() });
    expect((await request(app).get('/api/v1/services')).body.data.map((s) => s.id)).not.toContain(String(sty._id));
    const booking = await http.customerBook('RET', 'STY', '2026-11-04T11:00');
    expect(booking.status).toBe(422);
    expect(booking.body.error.code).toBe('SERVICE_UNAVAILABLE');
    const again = await owner('post', `/services/${sty._id}/archive`).send({});
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('INVALID_STATE_TRANSITION');
    expect((await auditsFor(sty._id)).map((a) => a.action)).toEqual(['service.archived']);
  });
});

describe('delete (ADM-11e)', () => {
  it('a service nobody booked goes, with one audit row naming it', async () => {
    const created = (await create()).body;
    const res = await owner('delete', `/services/${created.id}`);
    expect(res.status).toBe(204);
    expect((await owner('get', '/services')).body.data.map((s) => s.id)).not.toContain(created.id);
    const audits = await auditsFor(created.id);
    expect(audits.map((a) => a.action)).toEqual(['service.created', 'service.deleted']);
    expect(audits[1].changes.name).toEqual(['Silk Press', null]);
  });

  it('refused with SERVICE_IN_USE while an upcoming booking, a waiting standby entry or an active hold uses it', async () => {
    const booked = await http.customerBook('RET', 'STY', '2026-11-04T11:00');
    expect(booked.status).toBe(201);
    const res = await owner('delete', `/services/${fx.services.STY._id}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SERVICE_IN_USE');
    expect(res.body.error.details).toEqual({ upcomingAppointments: 1, waitingStandby: 0, activeHolds: 0 });
    expect(await ctx.models.Service.findById(fx.services.STY._id).lean()).not.toBeNull();

    const standby = await request(app).post('/api/v1/me/standby').set('x-test-user', clerkIdOf('RET2')).set('Idempotency-Key', randomUUID()).send({ serviceId: String(fx.services.WIG._id), preferredDate: '2026-11-20' });
    expect(standby.status, JSON.stringify(standby.body)).toBe(201);
    expect((await owner('delete', `/services/${fx.services.WIG._id}`)).body.error.details).toEqual({ upcomingAppointments: 0, waitingStandby: 1, activeHolds: 0 });

    const hold = await owner('post', '/holds').set('Idempotency-Key', randomUUID()).send({ serviceId: String(fx.services.MKO._id), startAt: tt('2026-11-05T09:00').toISOString() });
    expect(hold.status, JSON.stringify(hold.body)).toBe(201);
    expect((await owner('delete', `/services/${fx.services.MKO._id}`)).body.error.details).toEqual({ upcomingAppointments: 0, waitingStandby: 0, activeHolds: 1 });
  });

  it('a service with only cancelled bookings deletes, and the old appointment still shows its snapshot', async () => {
    const booked = await http.customerBook('RET', 'STY', '2026-11-04T11:00');
    const cancel = await owner('post', `/appointments/${booked.body.id}/cancel`).set('Idempotency-Key', randomUUID()).send({ reason: 'Moved away', notifyClient: false });
    expect(cancel.status, JSON.stringify(cancel.body)).toBe(200);
    expect((await owner('delete', `/services/${fx.services.STY._id}`)).status).toBe(204);
    const appt = await owner('get', `/appointments/${booked.body.id}`);
    expect(appt.status).toBe(200);
    expect(appt.body.service).toMatchObject({ name: fx.services.STY.name, durationMinutes: 60 });
  });

  it('unknown is 404; a customer is 403', async () => {
    expect((await owner('delete', '/services/0123456789abcdef01234567')).status).toBe(404);
    expect((await request(app).delete(`/api/v1/admin/services/${fx.services.STY._id}`).set('x-test-user', clerkIdOf('RET'))).status).toBe(403);
  });
});

// Pricing part 2 (plan Task 2): the editor takes part 1's fields, checked across fields on the merged document
describe('the new fields (ADM-20, ADM-21, ADM-22)', () => {
  let svc;
  beforeEach(async () => {
    await ctx.models.Service.insertMany(SALON_SERVICES);
    svc = Object.fromEntries((await ctx.models.Service.find({ slug: mongoose.trusted({ $in: SALON_SERVICES.map((x) => x.slug) }) }).lean()).map((x) => [x.slug, x]));
  });
  const paths = (res) => res.body.error.details.fields.map((f) => f.path);
  const full = { name: 'Silk press', group: 'cutting', priceType: 'from', priceCents: 30_000, durationMinutes: 120, shortestMinutes: 60, bufferAfterMinutes: 15, consultation: 'recommended', questions: ['length'], extrasNote: 'Trims extra.' };
  const patch = (slug, body) => owner('patch', `/services/${svc[slug]._id}`).send({ version: svc[slug].version, ...body });

  it('ADM-20: creates with every new field, shown publicly', async () => {
    const res = await create(full);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const pub = (await request(app).get('/api/v1/services')).body.data.find((x) => x.id === res.body.id);
    expect(pub).toMatchObject({ group: 'cutting', priceType: 'from', priceCents: 30_000, durationMinutes: 120, shortestMinutes: 60, consultation: 'recommended', questions: ['length'], extrasNote: 'Trims extra.' });
  });

  const bad = [
    ['group', (() => { const { group: _group, ...rest } = full; return rest; })()],
    ['group', { ...full, group: 'balayage' }],
    ['priceCents', { ...full, priceCents: undefined }],
    ['priceCents', { ...full, priceType: 'consultation', priceCents: 100 }],
    ['shortestMinutes', { ...full, shortestMinutes: 180 }],
    ['shortestMinutes', { ...full, shortestMinutes: 50 }],
    ['questions', { ...full, questions: ['length', 'length'] }],
    ['questions', { ...full, questions: ['colour'] }],
    ['extrasNote', { ...full, extrasNote: 'x'.repeat(121) }],
    ['group', { ...full, kind: 'consultation', consultation: 'none', questions: [] }],
    ['consultation', { ...full, kind: 'consultation', group: undefined, questions: [] }],
    ['questions', { ...full, kind: 'consultation', group: undefined, consultation: 'none' }],
  ];
  for (const [path, body] of bad) {
    it(`ADM-20: 400 on ${path} for ${JSON.stringify(body).slice(0, 90)}`, async () => {
      const res = await create(JSON.parse(JSON.stringify(body)));
      expect(res.status, JSON.stringify(res.body)).toBe(400);
      // An unknown question is reported on its item (questions.0)
      expect(paths(res).some((p) => p === path || p.startsWith(`${path}.`))).toBe(true);
    });
  }

  it('ADM-21: at consultation drops the amount; back to from needs one', async () => {
    const res = await patch('roots-touch-up', { priceType: 'consultation', priceCents: null });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ priceType: 'consultation', priceCents: null });
    const back = await owner('patch', `/services/${res.body.id}`).send({ priceType: 'from', version: res.body.version });
    expect(back.status).toBe(400);
    expect(paths(back)).toContain('priceCents');
  });

  it('ADM-21: the merged document is checked (a shorter time held than the shortest)', async () => {
    const res = await patch('roots-touch-up', { durationMinutes: 90 }); // shortest is 120
    expect(res.status).toBe(400);
    expect(paths(res)).toContain('shortestMinutes');
  });

  it('ADM-21: a group can not be cleared; an old row with no group still takes a rename', async () => {
    const res = await patch('cut-short', { group: null });
    expect(res.status).toBe(400);
    expect(paths(res)).toContain('group');
    const sty = fx.services.STY;
    expect((await owner('patch', `/services/${sty._id}`).send({ name: 'Renamed', version: sty.version })).status).toBe(200);
  });

  it('ADM-21: a stale version is 409 with the new fields, and the extras line is audited as changed', async () => {
    expect((await patch('cut-short', { extrasNote: 'Wash included.' })).status).toBe(200);
    const stale = await patch('cut-short', { consultation: 'recommended' });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
    expect((await ctx.models.Service.findById(svc['cut-short']._id).lean()).consultation).toBe('none');
    const audit = (await auditsFor(svc['cut-short']._id)).at(-1);
    expect(audit.changes.extrasNote).toBe('changed');
  });

  it('ADM-22: a booked appointment keeps its snapshot; a new booking gets the new values', async () => {
    const ownerBook = (startLocal) =>
      owner('post', '/appointments').set('Idempotency-Key', randomUUID()).send({ clientId: String(fx.clients.RET._id), serviceId: String(svc['roots-touch-up']._id), startAt: tt(startLocal).toISOString(), notifyClient: false });
    const first = await ownerBook('2026-11-04T09:00');
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const res = await patch('roots-touch-up', { group: 'relaxer', consultation: 'recommended', priceType: 'fixed', priceCents: 40_000, durationMinutes: 150, shortestMinutes: null });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const old = (await owner('get', `/appointments/${first.body.id}`)).body;
    expect(old.service).toMatchObject({ group: 'colour', priceType: 'from', priceCents: 35_000, durationMinutes: 180, shortestMinutes: 120 });
    const second = await ownerBook('2026-11-05T09:00');
    expect(second.status, JSON.stringify(second.body)).toBe(201);
    expect(second.body.service).toMatchObject({ group: 'relaxer', priceType: 'fixed', priceCents: 40_000, durationMinutes: 150, shortestMinutes: null });
  });
});

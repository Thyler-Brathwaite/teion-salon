// Pricing part 2 (plan Task 3): order within a group (ADM-23, ADM-26), restore (ADM-24) and the consultation
// guard (ADM-25), on Teion's list.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp, OWNER } from '../support/buildApp.js';
import { startDb } from '../support/db.js';
import { seedFixtures, clerkIdOf } from '../support/seed.js';
import { expectError } from '../support/bookingHttp.js';
import { SALON_SERVICES } from '../../src/domain/settings.js';
import { migrateReferenceData } from '../../src/repositories/migrate.js';
import { T0 } from '../support/fixtures.js';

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

const owner = (method, path) => request(app)[method](`/api/v1/admin${path}`).set('x-test-user', OWNER);
const fresh = async (slug) => ctx.models.Service.findOne({ slug }).lean();
const move = async (slug, direction, version) => owner('post', `/services/${(await fresh(slug))._id}/move`).send({ direction, version: version ?? (await fresh(slug)).version });
// The admin list has the slugs; it shares the public list's order (displayOrder, then id)
const inGroup = async (group) => (await owner('get', '/services')).body.data.filter((s) => s.group === group && !s.archivedAt).map((s) => s.slug);
const audits = (id, action) => ctx.models.AuditLog.find({ entityType: 'service', entityId: id, action }).lean();

describe('move (ADM-23)', () => {
  it('swaps with the neighbour in its group, both versions + 1, one audit row', async () => {
    const before = await inGroup('colour');
    expect(before.slice(0, 3)).toEqual(['roots-touch-up', 'colour-short', 'colour-medium-long']);
    const extensions = await inGroup('extensions');
    const res = await move('colour-short', 'up');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ slug: 'colour-short', version: svc['colour-short'].version + 1 });
    expect((await inGroup('colour')).slice(0, 3)).toEqual(['colour-short', 'roots-touch-up', 'colour-medium-long']);
    expect((await fresh('roots-touch-up')).version).toBe(svc['roots-touch-up'].version + 1);
    const rows = await audits(svc['colour-short']._id, 'service.moved');
    expect(rows).toHaveLength(1);
    expect(rows[0].changes.displayOrder).toEqual([svc['colour-short'].displayOrder, svc['roots-touch-up'].displayOrder]);

    expect((await move('roots-touch-up', 'down')).status).toBe(200);
    expect((await inGroup('colour')).slice(0, 3)).toEqual(['colour-short', 'colour-medium-long', 'roots-touch-up']);
    expect(await inGroup('extensions')).toEqual(extensions);
  });

  it('at the edge of its group is 409 at_edge', async () => {
    const res = await move('roots-touch-up', 'up');
    expectError(res, 409, 'INVALID_STATE_TRANSITION');
    expect(res.body.error.details).toMatchObject({ reason: 'at_edge' });
    const last = (await inGroup('colour')).at(-1);
    expect((await move(last, 'down')).body.error.details).toMatchObject({ reason: 'at_edge' });
  });

  it('tied orders are renumbered first, so a move moves exactly one place', async () => {
    await ctx.models.Service.updateMany({ group: 'cutting' }, { displayOrder: 0 });
    const made = await owner('post', '/services').send({ name: 'Fringe trim', group: 'cutting', durationMinutes: 30, bufferAfterMinutes: 15, priceCents: 5_000 });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const tied = await inGroup('cutting');
    expect(tied).toEqual(['cut-short', 'cut-medium-long', 'fringe-trim']);
    expect((await move('cut-medium-long', 'up')).status).toBe(200);
    expect(await inGroup('cutting')).toEqual(['cut-medium-long', 'cut-short', 'fringe-trim']);
  });

  it('a stale version is 409 VERSION_CONFLICT and nothing moves', async () => {
    const before = await inGroup('colour');
    expectError(await move('colour-short', 'up', svc['colour-short'].version - 1), 409, 'VERSION_CONFLICT');
    expect(await inGroup('colour')).toEqual(before);
  });
});

describe('restore (ADM-24)', () => {
  it('brings an archived service back to its place, with one audit row; not archived is 409', async () => {
    const before = await inGroup('relaxer');
    const id = svc['relaxer-root-touch-up']._id;
    expect((await owner('post', `/services/${id}/archive`).send({})).status).toBe(200);
    expect(await inGroup('relaxer')).not.toContain('relaxer-root-touch-up');
    const res = await owner('post', `/services/${id}/restore`).send({});
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ active: true, archivedAt: null });
    expect(await inGroup('relaxer')).toEqual(before);
    expect(await audits(id, 'service.restored')).toHaveLength(1);
    const again = await owner('post', `/services/${id}/restore`).send({});
    expectError(again, 409, 'INVALID_STATE_TRANSITION');
    expect(again.body.error.details).toMatchObject({ reason: 'not_archived' });
  });
});

describe('the consultation (ADM-25)', () => {
  it('the only active consultation can not be archived, deleted or hidden', async () => {
    const c = svc.consultation;
    for (const res of [
      await owner('post', `/services/${c._id}/archive`).send({}),
      await owner('delete', `/services/${c._id}`),
      await owner('patch', `/services/${c._id}`).send({ active: false, version: c.version }),
    ]) {
      expectError(res, 409, 'INVALID_STATE_TRANSITION');
      expect(res.body.error.details).toMatchObject({ reason: 'only_consultation' });
    }
    expect(await fresh('consultation')).toMatchObject({ active: true, archivedAt: null });
  });

  it('with a second active consultation, one can be archived', async () => {
    const other = await owner('post', '/services').send({ name: 'Bridal consultation', kind: 'consultation', durationMinutes: 30, bufferAfterMinutes: 0, priceCents: 20_000 });
    expect(other.status, JSON.stringify(other.body)).toBe(201);
    expect((await owner('post', `/services/${svc.consultation._id}/archive`).send({})).status).toBe(200);
  });
});

describe('a group change (ADM-26)', () => {
  it('puts the service last in its new group, unless an order is sent', async () => {
    const res = await owner('patch', `/services/${svc['cut-short']._id}`).send({ group: 'keratin', version: svc['cut-short'].version });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((await inGroup('keratin')).at(-1)).toBe('cut-short');
    const kept = await owner('patch', `/services/${svc['cut-medium-long']._id}`).send({ group: 'keratin', displayOrder: 0, version: svc['cut-medium-long'].version });
    expect(kept.status).toBe(200);
    expect(kept.body.displayOrder).toBe(0);
    expect((await inGroup('keratin'))[0]).toBe('cut-medium-long');
  });
});

// Final review, Important 1 and 2
describe('order survives (ADM-23b, ADM-26b)', () => {
  it('ADM-26b: a new service with no order sent goes last in its group', async () => {
    const made = await owner('post', '/services').send({ name: 'Fringe trim', group: 'cutting', durationMinutes: 30, bufferAfterMinutes: 15, priceCents: 5_000 });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect((await inGroup('cutting')).at(-1)).toBe('fringe-trim');
    const second = await owner('post', '/services').send({ name: 'Bang trim', group: 'cutting', durationMinutes: 30, bufferAfterMinutes: 15, priceCents: 5_000 });
    expect(second.status).toBe(201);
    expect(await inGroup('cutting')).toEqual(['cut-short', 'cut-medium-long', 'fringe-trim', 'bang-trim']);
  });

  it('ADM-23b: an order set by a move (renumbered rows included) survives a restart', async () => {
    // Weddings tied at 0 with a new row: the move renumbers wedding-salon to 10 but leaves it at version 1
    await ctx.models.Service.updateMany({ group: 'weddings' }, { displayOrder: 0 });
    const veil = await owner('post', '/services').send({ name: 'Veil fitting', group: 'weddings', durationMinutes: 30, bufferAfterMinutes: 15, priceCents: 5_000, displayOrder: 0 });
    expect(veil.status).toBe(201);
    expect((await move('veil-fitting', 'up')).status).toBe(200);
    const before = await inGroup('weddings');
    expect(before).toEqual(['wedding-salon', 'veil-fitting', 'wedding-home']);
    expect((await fresh('wedding-salon')).version).toBe(1);
    // As on the shared and production databases: the one-time switch has run
    await ctx.models.BookingSettings.updateOne({ _id: 'booking' }, { $set: { salonServicesLoaded: true } });
    await migrateReferenceData(ctx.models, { now: T0 });
    expect(await inGroup('weddings')).toEqual(before);
  });
});

describe('guards', () => {
  it('unknown is 404, a customer is 403, extra keys are 400', async () => {
    const id = svc['cut-short']._id;
    expect((await owner('post', '/services/0123456789abcdef01234567/move').send({ direction: 'up', version: 1 })).status).toBe(404);
    expect((await owner('post', '/services/0123456789abcdef01234567/restore').send({})).status).toBe(404);
    expect((await request(app).post(`/api/v1/admin/services/${id}/move`).set('x-test-user', clerkIdOf('RET')).send({ direction: 'up', version: 1 })).status).toBe(403);
    expect((await owner('post', `/services/${id}/move`).send({ direction: 'up', version: 1, by: 2 })).status).toBe(400);
    expect((await owner('post', `/services/${id}/move`).send({ direction: 'left', version: 1 })).status).toBe(400);
    expect((await owner('post', `/services/${id}/restore`).send({ now: true })).status).toBe(400);
    expect(fx).toBeTruthy();
  });
});

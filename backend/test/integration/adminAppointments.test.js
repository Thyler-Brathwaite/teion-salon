// B6b (B6B-B..D): the owner's appointments list, detail and private notes.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp, OWNER } from '../support/buildApp.js';
import { startDb } from '../support/db.js';
import { seedFixtures, clerkIdOf } from '../support/seed.js';
import { T0, HOUR, tt } from '../support/fixtures.js';

const DAY = 24 * HOUR;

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
  ({ app } = await buildBookingApp(ctx, { clock: createFixedClock(T0) }));
});

// Inserted directly (stamped, never the real date), as the history tests do
async function seed(name, startAt, { status = 'confirmed', service = 'STY', bookedAt, clientNotes = '' } = {}) {
  const s = fx.services[service];
  const endAt = new Date(startAt.getTime() + s.durationMinutes * 60_000);
  const created = await ctx.models.Appointment.create({
    clientId: fx.clients[name]._id,
    service: { serviceId: s._id, name: s.name, durationMinutes: s.durationMinutes, bufferAfterMinutes: s.bufferAfterMinutes, priceCents: s.priceCents, currency: 'TTD', serviceVersion: 1 },
    startAt,
    endAt,
    blockEndAt: new Date(endAt.getTime() + s.bufferAfterMinutes * 60_000),
    salonDate: startAt.toISOString().slice(0, 10),
    timezone: 'America/Port_of_Spain',
    status,
    source: 'admin',
    clientNotes,
    createdBy: { actorType: 'owner', clerkUserId: OWNER },
    createdAt: bookedAt ?? new Date(startAt.getTime() - 7 * DAY),
    updatedAt: bookedAt ?? new Date(startAt.getTime() - 7 * DAY),
  });
  return String(created._id);
}

const list = (query = '') => request(app).get(`/api/v1/admin/appointments${query}`).set('x-test-user', OWNER);
const ids = (res) => res.body.data.map((a) => a.id);

// Six appointments over three clients and two services, booked in a different order than they happen
async function seedMixed() {
  return {
    a: await seed('RET', tt('2026-10-28T10:00'), { status: 'completed', bookedAt: tt('2026-10-01T09:00') }),
    b: await seed('RET2', tt('2026-11-02T10:00'), { service: 'WIG', bookedAt: tt('2026-10-20T09:00') }),
    c: await seed('RET', tt('2026-11-02T14:00'), { status: 'cancelled', bookedAt: tt('2026-10-25T09:00') }),
    d: await seed('NEW', tt('2026-11-05T09:00'), { bookedAt: tt('2026-10-30T09:00') }),
    e: await seed('RET2', tt('2026-11-12T11:00'), { service: 'WIG', bookedAt: tt('2026-10-02T09:00') }),
    f: await seed('RET', tt('2026-11-20T09:00'), { bookedAt: tt('2026-11-01T09:00') }),
  };
}

describe('GET /admin/appointments (HIS-04, ADM-06, ADM-07)', () => {
  it('HIS-04 latest appointment first by default, and each filter returns exactly its set', async () => {
    const { a, b, c, d, e, f } = await seedMixed();
    const all = await list();
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    expect(ids(all)).toEqual([f, e, d, c, b, a]);
    expect(ids(await list('?status=confirmed'))).toEqual([f, e, d, b]);
    expect(ids(await list(`?serviceId=${fx.services.WIG._id}`))).toEqual([e, b]);
    expect(ids(await list(`?clientId=${fx.clients.RET._id}`))).toEqual([f, c, a]);
    expect(ids(await list('?from=2026-11-02&to=2026-11-05'))).toEqual([d, c, b]);
    const row = all.body.data.find((x) => x.id === b);
    expect(row).toMatchObject({ status: 'confirmed', client: { id: String(fx.clients.RET2._id), firstName: 'RET2' }, service: { name: fx.services.WIG.name } });
  });

  it('HIS-04 start_asc is time order and booked_desc is the most recently booked first', async () => {
    const { a, b, c, d, e, f } = await seedMixed();
    expect(ids(await list('?sort=start_asc'))).toEqual([a, b, c, d, e, f]);
    expect(ids(await list('?sort=booked_desc'))).toEqual([f, d, c, b, e, a]);
  });

  for (const sort of ['start_desc', 'start_asc', 'booked_desc']) {
    it(`HIS-04 paging with ${sort} walks every row once`, async () => {
      await seedMixed();
      const full = ids(await list(`?sort=${sort}`));
      const seen = [];
      let cursor = null;
      do {
        const res = await list(`?sort=${sort}&limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
        expect(res.status).toBe(200);
        seen.push(...ids(res));
        cursor = res.body.nextCursor;
      } while (cursor);
      expect(seen).toEqual(full);
    });
  }

  it('HIS-04 a cursor reused with another filter or sort is 400', async () => {
    await seedMixed();
    const first = await list('?limit=2');
    const cursor = encodeURIComponent(first.body.nextCursor);
    expect((await list(`?limit=2&status=confirmed&cursor=${cursor}`)).status).toBe(400);
    expect((await list(`?limit=2&sort=start_asc&cursor=${cursor}`)).status).toBe(400);
  });

  it('ADM-07 the Today section: from=to=today in time order', async () => {
    const { b, c } = await seedMixed();
    expect(ids(await list('?from=2026-11-02&to=2026-11-02&sort=start_asc'))).toEqual([b, c]);
  });

  it('ADM-07 bad queries are 400', async () => {
    for (const q of ['?sort=nope', '?limit=101', '?from=2026-11-05&to=2026-11-01', '?clientId=nope', '?extra=1']) {
      expect((await list(q)).status, q).toBe(400);
    }
  });

  it('ADM-06 search text is taken literally, quickly; names and phone digits match', async () => {
    const { a, c, f } = await seedMixed();
    for (const q of ['.*', '(a+)+$', '[', '\\']) {
      const started = Date.now();
      const res = await list(`?q=${encodeURIComponent(q)}`);
      expect(res.status, q).toBe(200);
      expect(res.body.data, q).toEqual([]);
      expect(Date.now() - started).toBeLessThan(2000);
    }
    // RET is the first seeded client: phone +18685550101
    expect(ids(await list('?q=RET&clientId=' + fx.clients.RET._id))).toEqual([f, c, a]);
    expect(ids(await list(`?q=${encodeURIComponent('555 0101')}`))).toEqual([f, c, a]);
  });

  it('a customer token is 403', async () => {
    const res = await request(app).get('/api/v1/admin/appointments').set('x-test-user', clerkIdOf('RET'));
    expect(res.status).toBe(403);
  });
});

describe('GET /admin/appointments/:id (ADM-08, CNS-07 admin half)', () => {
  it('answers the admin shape with the client notes and the version', async () => {
    const id = await seed('RET', tt('2026-11-12T11:00'), { clientNotes: 'Bring photos' });
    const res = await request(app).get(`/api/v1/admin/appointments/${id}`).set('x-test-user', OWNER);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ id, clientNotes: 'Bring photos', ownerNotes: '', client: { phone: fx.clients.RET.phone }, policyOverrides: [], version: expect.any(Number) });
  });

  it('unknown is 404, malformed is 400, a customer is 403', async () => {
    expect((await request(app).get('/api/v1/admin/appointments/0123456789abcdef01234567').set('x-test-user', OWNER)).status).toBe(404);
    expect((await request(app).get('/api/v1/admin/appointments/nope').set('x-test-user', OWNER)).status).toBe(400);
    const id = await seed('RET', tt('2026-11-12T11:00'));
    expect((await request(app).get(`/api/v1/admin/appointments/${id}`).set('x-test-user', clerkIdOf('RET'))).status).toBe(403);
  });
});

describe('PATCH /admin/appointments/:id (ADM-09)', () => {
  const patch = (id, body) => request(app).patch(`/api/v1/admin/appointments/${id}`).set('x-test-user', OWNER).send(body);

  it('ADM-09 saves the notes, bumps the version and audits the field name only', async () => {
    const id = await seed('RET', tt('2026-11-12T11:00'));
    const { version } = (await request(app).get(`/api/v1/admin/appointments/${id}`).set('x-test-user', OWNER)).body;
    const res = await patch(id, { ownerNotes: 'Prefers the left chair', version });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ ownerNotes: 'Prefers the left chair', version: version + 1 });
    const audits = await ctx.models.AuditLog.find({ entityId: id }).lean();
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ action: 'appointment.notes_updated', actor: { type: 'owner' } });
    expect(JSON.stringify(audits[0].changes)).toContain('ownerNotes');
    expect(JSON.stringify(audits[0].changes)).not.toContain('left chair');
  });

  it('ADM-09b a stale version is 409 VERSION_CONFLICT and keeps the first save', async () => {
    const id = await seed('RET', tt('2026-11-12T11:00'));
    const { version } = (await request(app).get(`/api/v1/admin/appointments/${id}`).set('x-test-user', OWNER)).body;
    expect((await patch(id, { ownerNotes: 'first', version })).status).toBe(200);
    const second = await patch(id, { ownerNotes: 'second', version });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('VERSION_CONFLICT');
    expect((await request(app).get(`/api/v1/admin/appointments/${id}`).set('x-test-user', OWNER)).body.ownerNotes).toBe('first');
  });

  it('clears with an empty string; refuses 1001 characters, control characters and extra fields', async () => {
    const id = await seed('RET', tt('2026-11-12T11:00'));
    let { version } = (await request(app).get(`/api/v1/admin/appointments/${id}`).set('x-test-user', OWNER)).body;
    version = (await patch(id, { ownerNotes: 'x', version })).body.version;
    const cleared = await patch(id, { ownerNotes: '', version });
    expect(cleared.status).toBe(200);
    expect(cleared.body.ownerNotes).toBe('');
    for (const body of [{ ownerNotes: 'a'.repeat(1001), version: cleared.body.version }, { ownerNotes: 'a\u0007b', version: cleared.body.version }, { ownerNotes: 'a', version: cleared.body.version, status: 'cancelled' }]) {
      expect((await patch(id, body)).status).toBe(400);
    }
    expect((await patch('0123456789abcdef01234567', { ownerNotes: 'a', version: 1 })).status).toBe(404);
  });
});

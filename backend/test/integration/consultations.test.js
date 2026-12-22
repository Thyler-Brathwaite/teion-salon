import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp } from '../support/buildApp.js';
import { startDb } from '../support/db.js';
import { seedFixtures, clerkIdOf } from '../support/seed.js';
import { bookingHttp, expectError } from '../support/bookingHttp.js';
import { T0, tt } from '../support/fixtures.js';

// Consultations and client notes (B6a; 04 §9, 08 §16 CNS-*). A consultation is
// an ordinary service with kind 'consultation': same engine, same rules (OD-29).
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
  fx.services.CNS = (
    await ctx.models.Service.create({ slug: 'consultation', name: 'Consultation', kind: 'consultation', durationMinutes: 30, bufferAfterMinutes: 0, priceCents: 0 })
  ).toObject();
  ({ app } = await buildBookingApp(ctx, { clock: createFixedClock(T0) }));
});

const NOTE = 'Thinking of a honey-blonde wig for a wedding';

const book = (name, service, localStart, extra = {}, key = randomUUID()) =>
  request(app)
    .post('/api/v1/me/appointments')
    .set('x-test-user', clerkIdOf(name))
    .set('Idempotency-Key', key)
    .send({ serviceId: String(fx.services[service]._id), startAt: tt(localStart).toISOString(), ...extra });

describe('booking a consultation', () => {
  it('CNS-01: an approved client books a consultation with a note; it claims 30 minutes and queues both emails', async () => {
    const res = await book('RET', 'CNS', '2026-11-04T10:00', { notes: NOTE });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.service.kind).toBe('consultation');
    expect(res.body.notes).toBe(NOTE);

    const claims = await ctx.models.SlotClaim.find().sort({ slotStart: 1 }).lean();
    expect(claims.map((c) => c.slotStart.toISOString())).toEqual([tt('2026-11-04T10:00').toISOString(), tt('2026-11-04T10:15').toISOString()]);
    expect(await ctx.models.Outbox.countDocuments()).toBe(2);

    const auditRow = await ctx.models.AuditLog.findOne({ action: 'appointment.create' }).lean();
    expect(auditRow.changes.clientNotes).toBe(true);
    expect(JSON.stringify(auditRow)).not.toContain('honey');
  });

  it('CNS-02: a consultation and a service never overlap, in either order', async () => {
    await http.ok(book('RET', 'CNS', '2026-11-04T10:00'));
    expectError(await book('RET2', 'STY', '2026-11-04T10:00'), 409, 'SLOT_UNAVAILABLE');

    await http.ok(book('RET', 'STY', '2026-11-05T10:00'));
    expectError(await book('RET2', 'CNS', '2026-11-05T10:00'), 409, 'SLOT_UNAVAILABLE');
  });

  it('CNS-03: a pending client cannot book a consultation', async () => {
    expectError(await book('PEN', 'CNS', '2026-11-04T10:00'), 403, 'CLIENT_NOT_APPROVED');
  });

  it('CNS-04: a new client outside a booking period cannot book a consultation', async () => {
    expectError(await book('NEW', 'CNS', '2026-11-04T10:00'), 403, 'NEW_CLIENT_WINDOW_CLOSED');
  });

  it('CNS-05: notes that are too long, multi-line, empty or blank are refused', async () => {
    for (const notes of ['x'.repeat(501), 'line\nbreak', '', '   ']) {
      expectError(await book('RET', 'CNS', '2026-11-04T10:00', { notes }), 400, 'VALIDATION_FAILED');
    }
  });

  it('CNS-06: a retried request replays the first answer; the same key with a different note is refused', async () => {
    const key = randomUUID();
    const first = await book('RET', 'CNS', '2026-11-04T10:00', { notes: NOTE }, key);
    expect(first.status).toBe(201);
    const again = await book('RET', 'CNS', '2026-11-04T10:00', { notes: NOTE }, key);
    expect(again.status).toBe(201);
    expect(again.body).toEqual(first.body);
    expectError(await book('RET', 'CNS', '2026-11-04T10:00', { notes: 'Something else' }, key), 422, 'IDEMPOTENCY_KEY_REUSED');
  });

  it('CNS-07: another client cannot see the note; the owner sees it as clientNotes', async () => {
    const appt = await http.ok(book('RET', 'CNS', '2026-11-04T10:00', { notes: NOTE }));
    const other = await request(app).get(`/api/v1/me/appointments/${appt.id}`).set('x-test-user', clerkIdOf('RET2'));
    expect(other.status).toBe(404);

    const cancelled = await http.ok(http.ownerCancel(appt.id), 200);
    expect(cancelled.clientNotes).toBe(NOTE);
    expect(cancelled).not.toHaveProperty('notes');
    expect(cancelled.service.kind).toBe('consultation');
  });

  it('CNS-10: notes are optional for every kind', async () => {
    const styled = await http.ok(book('RET', 'STY', '2026-11-04T10:00', { notes: 'Short layers please' }));
    expect(styled.notes).toBe('Short layers please');
    expect(styled.service.kind).toBe('service');

    const plain = await http.ok(book('RET2', 'CNS', '2026-11-05T10:00'));
    expect(plain.notes).toBeNull();
    const rows = await ctx.models.AuditLog.find({ action: 'appointment.create' }).lean();
    const auditRow = rows.find((row) => String(row.entityId) === plain.id);
    expect(auditRow.changes).not.toHaveProperty('clientNotes');
  });

  it('★CNS-11: a note with accents and emoji is stored and echoed exactly', async () => {
    const notes = 'Nöelle, 2 wigs 💇🏾‍♀️ — ok?';
    const appt = await http.ok(book('RET', 'CNS', '2026-11-04T10:00', { notes }));
    expect(appt.notes).toBe(notes);
    const read = await request(app).get(`/api/v1/me/appointments/${appt.id}`).set('x-test-user', clerkIdOf('RET'));
    expect(read.body.notes).toBe(notes);
  });

  it('★CNS-12: an appointment written before B6a reads with kind "service" and no note', async () => {
    const startAt = tt('2026-11-04T10:00');
    const { insertedId } = await ctx.models.Appointment.collection.insertOne({
      clientId: fx.clients.RET._id,
      resourceId: 'teion',
      service: { serviceId: fx.services.STY._id, name: 'Service STY', durationMinutes: 60, bufferAfterMinutes: 15, priceCents: 10000, currency: 'TTD', serviceVersion: 1 },
      startAt,
      endAt: tt('2026-11-04T11:00'),
      blockEndAt: tt('2026-11-04T11:15'),
      salonDate: '2026-11-04',
      timezone: 'America/Port_of_Spain',
      status: 'confirmed',
      source: 'customer',
      createdBy: { actorType: 'client', clerkUserId: clerkIdOf('RET') },
      policyOverrides: [],
      cancellation: null,
      rescheduleHistory: [],
      outcome: null,
      ownerNotes: '',
      standbyEntryId: null,
      newClientWindowId: null,
      version: 0,
      createdAt: T0,
      updatedAt: T0,
    });
    const res = await request(app).get(`/api/v1/me/appointments/${insertedId}`).set('x-test-user', clerkIdOf('RET'));
    expect(res.status).toBe(200);
    expect(res.body.service.kind).toBe('service');
    expect(res.body.notes).toBeNull();
  });

  it('the owner booking route does not take client notes (it already has ownerNotes)', async () => {
    const res = await http.ownerBook('RET', 'CNS', '2026-11-04T10:00', { notes: NOTE });
    expectError(res, 400, 'VALIDATION_FAILED');
  });
});

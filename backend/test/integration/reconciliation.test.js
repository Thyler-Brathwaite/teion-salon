import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import mongoose from 'mongoose';
import { createFixedClock } from '../../src/lib/clock.js';
import { reconcile } from '../../src/domain/reconciliation.js';
import { buildBookingApp, OWNER } from '../support/buildApp.js';
import { startDb } from '../support/db.js';
import { seedFixtures } from '../support/seed.js';
import { bookingHttp } from '../support/bookingHttp.js';
import { T0, MINUTE, tt } from '../support/fixtures.js';

let ctx;
let fx;
let app;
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
  ({ app } = await buildBookingApp(ctx, { clock }));
});

const count = (model, filter = {}) => ctx.models[model].countDocuments(filter);
const run = () => reconcile({ models: ctx.models, now: clock.now() });

describe('reconciliation (REC-01, 07 FM-14)', () => {
  it('reports an appointment without claims and a claim without a holder, and deletes nothing', async () => {
    const appt = await http.ok(http.customerBook('RET', 'STY', '2026-11-04T10:00'));
    // Test only: simulate a bug that wrote the appointment without its claims
    await ctx.models.SlotClaim.deleteMany({ holderType: 'appointment', holderId: appt.id });
    const [stray] = await ctx.models.SlotClaim.insertMany([
      { resourceId: 'teion', slotStart: tt('2026-11-05T09:00'), holderType: 'appointment', holderId: new mongoose.Types.ObjectId() },
    ]);

    const report = await run();

    expect(report.count).toBe(2);
    expect(report.missingClaims).toHaveLength(1);
    expect(report.missingClaims[0]).toMatchObject({ holderType: 'appointment', holderId: String(appt.id) });
    // STY 60 min + 15 min buffer = five 15-minute granules from 10:00
    expect(report.missingClaims[0].missing.map((d) => d.toISOString())).toEqual(
      ['10:00', '10:15', '10:30', '10:45', '11:00'].map((t) => tt(`2026-11-04T${t}`).toISOString()),
    );
    expect(report.orphanClaims).toEqual([String(stray._id)]);
    expect(await count('Appointment', { _id: appt.id, status: 'confirmed' })).toBe(1);
    expect(await count('SlotClaim')).toBe(1);
  });

  it('finds nothing wrong after a clean booking, a closure and an active hold', async () => {
    await http.ok(http.customerBook('RET', 'STY', '2026-11-04T10:00'));
    await http.ok(
      request(app)
        .post('/api/v1/admin/closures')
        .set('x-test-user', OWNER)
        .set('Idempotency-Key', randomUUID())
        .send({ startAt: tt('2026-11-06T09:00').toISOString(), endAt: tt('2026-11-06T12:00').toISOString() }),
    );
    await http.ok(
      request(app)
        .post('/api/v1/admin/holds')
        .set('x-test-user', OWNER)
        .set('Idempotency-Key', randomUUID())
        .send({ serviceId: String(fx.services.STY._id), startAt: tt('2026-11-07T13:00').toISOString() }),
    );

    expect(await run()).toEqual({ missingClaims: [], orphanClaims: [], count: 0 });
  });

  it('counts claims left behind by a cancelled appointment as orphans', async () => {
    const appt = await http.ok(http.customerBook('RET', 'STY', '2026-11-04T10:00'));
    const claims = await ctx.models.SlotClaim.find({ holderId: appt.id }).lean();
    await http.ok(http.ownerCancel(appt.id), 200);
    // Test only: put the released claims back, as a bug that forgot to release them would leave them
    await ctx.models.SlotClaim.insertMany(claims);

    const report = await run();

    expect(report.orphanClaims.sort()).toEqual(claims.map((c) => String(c._id)).sort());
    expect(report.count).toBe(5);
  });

  it("leaves an expired hold's claims to lazy cleanup and doesn't expect claims for a finished appointment", async () => {
    await http.ok(
      request(app)
        .post('/api/v1/admin/holds')
        .set('x-test-user', OWNER)
        .set('Idempotency-Key', randomUUID())
        .send({ serviceId: String(fx.services.STY._id), startAt: tt('2026-11-04T13:00').toISOString() }),
    );
    const appt = await http.ok(http.customerBook('RET', 'STY', '2026-11-04T10:00'));
    await ctx.models.SlotClaim.deleteMany({ holderId: appt.id });
    clock.set(new Date(tt('2026-11-04T11:15').getTime() + MINUTE));

    expect(await run()).toEqual({ missingClaims: [], orphanClaims: [], count: 0 });
  });

  it('reads one consistent snapshot: a booking committed between its reads is not reported', async () => {
    let booked = false;
    const hooks = {
      afterAppointmentsRead: async () => {
        if (booked) return;
        booked = true;
        await http.ok(http.customerBook('RET', 'STY', '2026-11-04T10:00'));
      },
    };
    const report = await reconcile({ models: ctx.models, now: clock.now(), hooks });
    expect(booked).toBe(true);
    expect(report).toEqual({ missingClaims: [], orphanClaims: [], count: 0 });
  });
});

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { createFixedClock } from '../../src/lib/clock.js';
import { createOutboxRepo } from '../../src/repositories/outboxRepo.js';
import { createReminderService } from '../../src/domain/reminderService.js';
import { buildBookingApp } from '../support/buildApp.js';
import { bookingHttp } from '../support/bookingHttp.js';
import { startDb } from '../support/db.js';
import { seedFixtures } from '../support/seed.js';
import { T0, tt } from '../support/fixtures.js';

// REM-01..03: the day-before reminder job (reminders plan, Task 1). T0 is Mon 2 Nov
// 08:00 salon time; Tue 3 Nov is closed, so moves and late bookings happen on a day
// with no visits of its own.
let ctx;
let fx;
let clock;
let env;
let http;
let reminders;

beforeAll(async () => {
  ctx = await startDb();
});
afterAll(async () => {
  await ctx?.stop();
});

async function setup({ settings } = {}) {
  await ctx.reset();
  fx = await seedFixtures(ctx.models, { settings });
  clock = createFixedClock(T0);
  env = await buildBookingApp(ctx, { clock });
  http = bookingHttp(() => ({ app: env.app, fx }));
  reminders = createReminderService({ repos: { outbox: createOutboxRepo(ctx.models, ctx.connection) }, clock });
}

beforeEach(() => setup());

const at = (local) => clock.set(tt(local));
const reminderRows = () => ctx.models.Outbox.find({ eventType: 'appointment.reminder' }).sort({ 'templateData.startAt': 1 }).lean();
const book = async (name, local) => (await http.ok(http.ownerBook(name, 'STY', local, { notifyClient: false }))).id;
const move = (id, local) => http.ok(http.reschedule(id, local, { notifyClient: false }), 200);

describe('reminder queue (REM)', () => {
  it('REM-01 queues tomorrow\'s visits from 10:00 salon time, once, for clients with an email', async () => {
    const ret = await book('RET', '2026-11-04T10:00');
    await book('WALK', '2026-11-04T13:00');
    const ret2 = await book('RET2', '2026-11-05T10:00');

    at('2026-11-03T09:59');
    expect(await reminders.queueDue()).toEqual({ queued: 0 });

    at('2026-11-03T10:00');
    expect(await reminders.queueDue()).toEqual({ queued: 1 });
    const [first] = await reminderRows();
    expect(first).toMatchObject({
      eventType: 'appointment.reminder',
      status: 'pending',
      recipient: { kind: 'client', email: 'ret@example.com' },
      dedupeKey: `appointment.reminder:${ret}:${tt('2026-11-04T10:00').toISOString()}:client`,
      templateData: { appointmentId: ret, startAt: tt('2026-11-04T10:00').toISOString() },
    });

    at('2026-11-03T23:59');
    expect(await reminders.queueDue()).toEqual({ queued: 0 });

    at('2026-11-04T00:01');
    expect(await reminders.queueDue()).toEqual({ queued: 0 });
    expect(await reminderRows()).toHaveLength(1);

    at('2026-11-04T10:00');
    expect(await reminders.queueDue()).toEqual({ queued: 1 });
    const rows = await reminderRows();
    expect(rows.map((r) => r.templateData.appointmentId)).toEqual([ret, ret2]);
  });

  it('REM-01 reminders switched off queue nothing', async () => {
    await ctx.models.BookingSettings.updateOne({ _id: 'booking' }, { remindersEnabled: false });
    await book('RET', '2026-11-04T10:00');
    at('2026-11-03T10:00');
    expect(await reminders.queueDue()).toEqual({ queued: 0 });
    expect(await reminderRows()).toHaveLength(0);
  });

  it('REM-01 a settings document without the field counts as on', async () => {
    await ctx.models.BookingSettings.collection.updateOne({ _id: 'booking' }, { $unset: { remindersEnabled: '' } });
    await book('RET', '2026-11-04T10:00');
    at('2026-11-03T10:00');
    expect(await reminders.queueDue()).toEqual({ queued: 1 });
  });

  it('REM-02 a visit booked after 10:00 the day before gets none', async () => {
    at('2026-11-03T10:30');
    await book('RET', '2026-11-04T15:00');
    at('2026-11-03T10:35');
    expect(await reminders.queueDue()).toEqual({ queued: 0 });
  });

  it('REM-02 moved into tomorrow before 10:00 gets one; after 10:00 gets none', async () => {
    const early = await book('RET', '2026-11-05T10:00');
    const late = await book('RET2', '2026-11-05T13:00');
    at('2026-11-03T09:00');
    await move(early, '2026-11-04T10:00');
    at('2026-11-03T10:30');
    await move(late, '2026-11-04T13:00');
    at('2026-11-03T10:35');
    expect(await reminders.queueDue()).toEqual({ queued: 1 });
    const [only] = await reminderRows();
    expect(only.templateData).toEqual({ appointmentId: early, startAt: tt('2026-11-04T10:00').toISOString() });
  });

  it('REM-02 moved away from tomorrow gets none for tomorrow, and one the day before its new date', async () => {
    const id = await book('RET', '2026-11-04T10:00');
    at('2026-11-03T09:00');
    await move(id, '2026-11-06T10:00');
    at('2026-11-03T10:00');
    expect(await reminders.queueDue()).toEqual({ queued: 0 });
    at('2026-11-05T10:00');
    expect(await reminders.queueDue()).toEqual({ queued: 1 });
    const [only] = await reminderRows();
    expect(only.templateData.startAt).toBe(tt('2026-11-06T10:00').toISOString());
  });

  it('REM-02 a cancelled visit gets none', async () => {
    const id = await book('RET', '2026-11-04T10:00');
    await http.ok(http.ownerCancel(id), 200);
    at('2026-11-03T10:00');
    expect(await reminders.queueDue()).toEqual({ queued: 0 });
  });

  it('REM-03 repeated and parallel runs leave one row per visit and never throw', async () => {
    await book('RET', '2026-11-04T10:00');
    await book('RET2', '2026-11-04T13:00');
    at('2026-11-03T10:00');
    const [a, b] = await Promise.all([reminders.queueDue(), reminders.queueDue()]);
    expect(a.queued + b.queued).toBe(2);
    at('2026-11-03T10:05');
    expect(await reminders.queueDue()).toEqual({ queued: 0 });
    expect(await reminderRows()).toHaveLength(2);
  });
});

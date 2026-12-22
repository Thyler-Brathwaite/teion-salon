import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { ClearableText, Id, Phone, Text } from './schemas.js';
import { CONSULTATION_LEVELS, PRICE_TYPES, QUESTION_KEYS, SERVICE_GROUPS } from '../domain/serviceGroups.js';
import { toAdminAppointment, toAdminService, toAdminSettings } from './serializers.js';

// The owner's configuration (B6b), mounted under /admin (owner guard in app.js): services (B6B-F), booking
// settings (B6B-G) and opening hours (B6B-H). Checks that need stored data (the longest opening period,
// versions, what still uses a service) are the service's.
const G = 15;
const quarterHours = (min, max) => z.number().int().min(min).max(max).multipleOf(G, `must be a multiple of ${G} minutes`);
const int = (min, max) => z.number().int().min(min).max(max);

// B6B-G limits (owner-approved). lateBehavior stays 'block', the only behaviour built.
// Start times are counted from midnight UTC (time.gridInstants), so only steps that divide an hour start the day
// at 09:00 and stay on the same times every day (final review)
const SettingsBody = z.strictObject({
  startIncrementMinutes: z.union([z.literal(15), z.literal(30), z.literal(60)]),
  minNoticeMinutes: int(0, 10_080),
  horizonMonths: int(1, 12),
  maxUpcomingPerClient: int(1, 10),
  defaultBufferMinutes: quarterHours(0, 120),
  cancellationPolicy: z.strictObject({ afterBookingHours: int(0, 168), beforeAppointmentHours: int(0, 168), lateBehavior: z.literal('block') }),
  standbyRemoveBeforeHours: int(0, 168),
  maxActiveStandbyPerClient: int(1, 10),
  ownerHoldMinutes: int(5, 60),
  // Any number the site accepts, kept as typed, for display
  salonPhone: z
    .string()
    .trim()
    .max(30)
    .refine((value) => Phone.safeParse(value).success, 'must be a valid phone number'),
  // Reminders plan (R-F): the day-before reminder email
  remindersEnabled: z.boolean(),
  version: z.number().int().min(0),
});

// B6B-H: HH:mm on the 15-minute grid; an end may be 24:00
const TIME = /^([01]\d|2[0-3]):(00|15|30|45)$/;
const minutesOf = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
const HoursBody = z
  .strictObject({
    days: z
      .array(
        z.strictObject({
          weekday: z.number().int().min(0).max(6),
          intervals: z
            .array(
              z.strictObject({
                start: z.string().regex(TIME, 'must be HH:mm on the 15-minute grid'),
                end: z.string().refine((v) => TIME.test(v) || v === '24:00', 'must be HH:mm on the 15-minute grid, at most 24:00'),
              }),
            )
            .max(4),
        }),
      )
      .length(7),
    version: z.number().int().min(0),
  })
  .superRefine((body, ctx) => {
    if (new Set(body.days.map((d) => d.weekday)).size !== 7) ctx.addIssue({ code: 'custom', path: ['days'], message: 'each weekday exactly once' });
    body.days.forEach((day, d) => {
      day.intervals.forEach((interval, i) => {
        if (!TIME.test(interval.start) || !(TIME.test(interval.end) || interval.end === '24:00')) return;
        if (minutesOf(interval.start) >= minutesOf(interval.end)) ctx.addIssue({ code: 'custom', path: ['days', d, 'intervals', i, 'end'], message: 'must be after start' });
        const previous = day.intervals[i - 1];
        if (previous && minutesOf(previous.end) >= minutesOf(interval.start)) {
          ctx.addIssue({ code: 'custom', path: ['days', d, 'intervals', i, 'start'], message: 'must come after the previous period, with a gap' });
        }
      });
    });
  });

export function adminConfigRouter({ config }) {
  const router = Router();
  const actorOf = (req) => ({ type: 'owner', clerkUserId: req.auth.userId });
  const byId = z.strictObject({ id: Id });

  const serviceFields = {
    name: Text(60),
    description: ClearableText(500),
    durationMinutes: quarterHours(G, 480),
    bufferAfterMinutes: quarterHours(0, 120),
    priceCents: z.number().int().min(0).nullable(),
    kind: z.enum(['service', 'consultation']),
    displayOrder: z.number().int().min(0).max(1000),
    active: z.boolean(),
    // Pricing part 2 (P2-C): part 1's fields; checks across fields are the domain's (P2-D)
    group: z.enum(SERVICE_GROUPS).nullable(),
    shortestMinutes: quarterHours(G, 480).nullable(),
    priceType: z.enum(PRICE_TYPES),
    consultation: z.enum(CONSULTATION_LEVELS),
    questions: z
      .array(z.enum(QUESTION_KEYS))
      .max(QUESTION_KEYS.length)
      .refine((list) => new Set(list).size === list.length, 'each question once'),
    extrasNote: ClearableText(120),
  };

  router.get('/services', validate({ query: z.strictObject({}) }), async (req, res) => {
    res.json({ data: (await config.listServices()).map(toAdminService) });
  });

  const createBody = z.strictObject({
    ...serviceFields,
    description: serviceFields.description.optional(),
    priceCents: serviceFields.priceCents.optional(),
    kind: serviceFields.kind.optional(),
    displayOrder: serviceFields.displayOrder.optional(),
    active: serviceFields.active.optional(),
    group: serviceFields.group.optional(),
    shortestMinutes: serviceFields.shortestMinutes.optional(),
    priceType: serviceFields.priceType.optional(),
    consultation: serviceFields.consultation.optional(),
    questions: serviceFields.questions.optional(),
    extrasNote: serviceFields.extrasNote.optional(),
  });
  router.post('/services', validate({ body: createBody }), async (req, res) => {
    const service = await config.createService({ actor: actorOf(req), input: req.valid.body, requestId: req.id });
    res.status(201).json(toAdminService(service));
  });

  const patchBody = z
    .strictObject({ ...Object.fromEntries(Object.entries(serviceFields).map(([k, v]) => [k, v.optional()])), version: z.number().int().min(0) })
    .refine((v) => Object.keys(v).length > 1, 'at least one field is required');
  router.patch('/services/:id', validate({ params: byId, body: patchBody }), async (req, res) => {
    const { version, ...fields } = req.valid.body;
    const service = await config.updateService({ actor: actorOf(req), serviceId: req.valid.params.id, version, fields, requestId: req.id });
    res.json(toAdminService(service));
  });

  router.post('/services/:id/archive', validate({ params: byId, body: z.strictObject({}) }), async (req, res) => {
    const service = await config.archiveService({ actor: actorOf(req), serviceId: req.valid.params.id, requestId: req.id });
    res.json(toAdminService(service));
  });

  // Pricing part 2: order within a group (P2-E) and back from the archive (P2-F)
  const MoveBody = z.strictObject({ direction: z.enum(['up', 'down']), version: z.number().int().min(0) });
  router.post('/services/:id/move', validate({ params: byId, body: MoveBody }), async (req, res) => {
    const { direction, version } = req.valid.body;
    res.json(toAdminService(await config.moveService({ actor: actorOf(req), serviceId: req.valid.params.id, direction, version, requestId: req.id })));
  });

  router.post('/services/:id/restore', validate({ params: byId, body: z.strictObject({}) }), async (req, res) => {
    res.json(toAdminService(await config.restoreService({ actor: actorOf(req), serviceId: req.valid.params.id, requestId: req.id })));
  });

  router.delete('/services/:id', validate({ params: byId }), async (req, res) => {
    await config.deleteService({ actor: actorOf(req), serviceId: req.valid.params.id, requestId: req.id });
    res.status(204).end();
  });

  router.get('/settings/booking', validate({ query: z.strictObject({}) }), async (req, res) => {
    res.json(toAdminSettings(await config.getSettings()));
  });

  router.put('/settings/booking', validate({ body: SettingsBody }), async (req, res) => {
    const { version, ...fields } = req.valid.body;
    res.json(toAdminSettings(await config.updateSettings({ actor: actorOf(req), version, fields, requestId: req.id })));
  });

  router.get('/opening-hours', validate({ query: z.strictObject({}) }), async (req, res) => {
    res.json(await config.getHours());
  });

  router.put('/opening-hours', validate({ body: HoursBody }), async (req, res) => {
    const days = [...req.valid.body.days].sort((a, b) => a.weekday - b.weekday);
    const { days: saved, version, outside, settings, now } = await config.updateHours({ actor: actorOf(req), days, version: req.valid.body.version, requestId: req.id });
    res.json({ days: saved, version, appointmentsOutsideNewHours: outside.map(({ appointment, client }) => toAdminAppointment(appointment, client, { now, settings })) });
  });

  return router;
}

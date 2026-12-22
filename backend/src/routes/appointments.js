import { Router } from 'express';
import { z } from 'zod';
import { idempotency } from '../middleware/idempotency.js';
import { validate } from '../middleware/validate.js';
import { OVERRIDABLE_RULES } from '../domain/bookingRules.js';
import { AdminAppointmentsQuery, ClearableText, ConsultFor, HairAnswers, HistoryQuery, Id, Instant, LengthMinutes, oneOfServiceIdOrIds, ServiceIds, Text } from './schemas.js';
import { toAdminAppointment, toCustomerAppointment } from './serializers.js';

// Customer appointment routes, mounted under /me. Identity always comes from
// the token: a clientId (or price, duration, status) in the body is a 400.
export function meAppointmentsRouter({ booking, idempotencyRepo, clock, writeLimit }) {
  const router = Router();
  const idem = [writeLimit, idempotency({ repo: idempotencyRepo, clock })];
  const byId = validate({ params: z.strictObject({ id: Id }) });

  router.post('/appointments', validate({ body: z.strictObject({ serviceId: Id, startAt: Instant, notes: Text(500).optional(), hair: HairAnswers.optional(), consultFor: ConsultFor.optional() }) }), idem, async (req, res) => {
    const { body } = await booking.createAppointment({
      actor: { type: 'client', clerkUserId: req.auth.userId },
      serviceId: req.valid.body.serviceId,
      startAt: req.valid.body.startAt,
      clientNotes: req.valid.body.notes ?? '',
      hair: req.valid.body.hair ?? null,
      consultFor: req.valid.body.consultFor ?? null,
      idempotency: req.idempotency,
      requestId: req.id,
      respond: ({ appointment, settings, now }) => toCustomerAppointment(appointment, { now, settings }),
    });
    res.status(201).json(body);
  });

  router.post('/appointments/:id/cancel', validate({ params: z.strictObject({ id: Id }), body: z.strictObject({ reason: Text(300).optional() }) }), idem, async (req, res) => {
    const { body } = await booking.cancelAppointment({
      actor: { type: 'client', clerkUserId: req.auth.userId },
      appointmentId: req.valid.params.id,
      reason: req.valid.body.reason ?? '',
      idempotency: req.idempotency,
      requestId: req.id,
      respond: ({ appointment, settings, now }) => toCustomerAppointment(appointment, { now, settings }),
    });
    res.json(body);
  });

  router.get('/appointments', validate({ query: HistoryQuery }), async (req, res) => {
    const { data, nextCursor, settings, now } = await booking.listClientHistory({ clerkUserId: req.auth.userId, query: req.valid.query });
    res.json({ data: data.map((appointment) => toCustomerAppointment(appointment, { now, settings })), nextCursor });
  });

  router.get('/appointments/:id', byId, async (req, res) => {
    const { appointment, settings, now } = await booking.getClientAppointment({ clerkUserId: req.auth.userId, appointmentId: req.valid.params.id });
    res.json(toCustomerAppointment(appointment, { now, settings }));
  });

  return router;
}

const overridesSchema = z
  .array(z.strictObject({ rule: z.enum([...OVERRIDABLE_RULES]), reason: Text(300) }))
  .max(5)
  .refine((list) => new Set(list.map((o) => o.rule)).size === list.length, 'each rule can be overridden once');

// Owner appointment routes, mounted under /admin (owner guard applied in app.js).
// Same BookingService and validation as customers, plus audited policy overrides.
export function adminAppointmentsRouter({ booking, idempotencyRepo, clock, writeLimit }) {
  const router = Router();
  const idem = [writeLimit, idempotency({ repo: idempotencyRepo, clock })];

  const createBody = z.strictObject({
    clientId: Id,
    serviceId: Id.optional(),
    serviceIds: ServiceIds.optional(),
    lengthMinutes: LengthMinutes.optional(),
    startAt: Instant,
    overrides: overridesSchema.optional(),
    notifyClient: z.boolean(),
    standbyEntryId: Id.optional(),
    holdId: Id.optional(),
    ownerNotes: Text(1000).optional(),
    hair: HairAnswers.optional(),
    consultFor: ConsultFor.optional(),
  }).superRefine(oneOfServiceIdOrIds);

  router.post('/appointments', validate({ body: createBody }), idem, async (req, res) => {
    const input = req.valid.body;
    const { body } = await booking.createAppointment({
      actor: { type: 'owner', clerkUserId: req.auth.userId },
      clientId: input.clientId,
      serviceIds: input.serviceIds ?? [input.serviceId],
      lengthMinutes: input.lengthMinutes ?? null,
      startAt: input.startAt,
      overrides: input.overrides ?? [],
      notifyClient: input.notifyClient,
      standbyEntryId: input.standbyEntryId ?? null,
      holdId: input.holdId ?? null,
      ownerNotes: input.ownerNotes ?? '',
      hair: input.hair ?? null,
      consultFor: input.consultFor ?? null,
      idempotency: req.idempotency,
      requestId: req.id,
      respond: ({ appointment, client, settings, now }) => toAdminAppointment(appointment, client, { now, settings }),
    });
    res.status(201).json(body);
  });

  // B6B-B..D: the list, one appointment, and the owner's private notes
  router.get('/appointments', validate({ query: AdminAppointmentsQuery }), async (req, res) => {
    const { data, nextCursor, settings, now } = await booking.listOwnerAppointments({ query: req.valid.query });
    res.json({ data: data.map(({ appointment, client }) => toAdminAppointment(appointment, client, { now, settings })), nextCursor });
  });

  router.get('/appointments/:id', validate({ params: z.strictObject({ id: Id }) }), async (req, res) => {
    const { appointment, client, settings, now } = await booking.getOwnerAppointment({ appointmentId: req.valid.params.id });
    res.json(toAdminAppointment(appointment, client, { now, settings }));
  });

  router.patch(
    '/appointments/:id',
    validate({ params: z.strictObject({ id: Id }), body: z.strictObject({ ownerNotes: ClearableText(1000), version: z.number().int().min(0) }) }),
    async (req, res) => {
      const { appointment, client, settings, now } = await booking.updateOwnerNotes({
        actor: { type: 'owner', clerkUserId: req.auth.userId },
        appointmentId: req.valid.params.id,
        ownerNotes: req.valid.body.ownerNotes,
        version: req.valid.body.version,
        requestId: req.id,
      });
      res.json(toAdminAppointment(appointment, client, { now, settings }));
    },
  );

  router.post(
    '/appointments/:id/cancel',
    validate({ params: z.strictObject({ id: Id }), body: z.strictObject({ reason: Text(300), notifyClient: z.boolean() }) }),
    idem,
    async (req, res) => {
      const { body } = await booking.cancelAppointment({
        actor: { type: 'owner', clerkUserId: req.auth.userId },
        appointmentId: req.valid.params.id,
        reason: req.valid.body.reason,
        notifyClient: req.valid.body.notifyClient,
        idempotency: req.idempotency,
        requestId: req.id,
        respond: ({ appointment, client, settings, now }) => toAdminAppointment(appointment, client, { now, settings }),
      });
      res.json(body);
    },
  );

  router.post(
    '/appointments/:id/reschedule',
    validate({ params: z.strictObject({ id: Id }), body: z.strictObject({ startAt: Instant, overrides: overridesSchema.optional(), notifyClient: z.boolean() }) }),
    idem,
    async (req, res) => {
      const { body } = await booking.rescheduleAppointment({
        actor: { type: 'owner', clerkUserId: req.auth.userId },
        appointmentId: req.valid.params.id,
        startAt: req.valid.body.startAt,
        overrides: req.valid.body.overrides ?? [],
        notifyClient: req.valid.body.notifyClient,
        idempotency: req.idempotency,
        requestId: req.id,
        respond: ({ appointment, client, settings, now }) => toAdminAppointment(appointment, client, { now, settings }),
      });
      res.json(body);
    },
  );

  for (const [path, outcome] of [['complete', 'complete'], ['no-show', 'no_show']]) {
    router.post(`/appointments/:id/${path}`, validate({ params: z.strictObject({ id: Id }), body: z.strictObject({}) }), async (req, res) => {
      const { appointment, client, settings, now } = await booking.markOutcome({
        actor: { type: 'owner', clerkUserId: req.auth.userId },
        appointmentId: req.valid.params.id,
        outcome,
        requestId: req.id,
      });
      res.json(toAdminAppointment(appointment, client, { now, settings }));
    });
  }

  return router;
}

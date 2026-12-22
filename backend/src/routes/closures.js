import { Router } from 'express';
import { z } from 'zod';
import { idempotency } from '../middleware/idempotency.js';
import { validate } from '../middleware/validate.js';
import { Id, Instant, LocalDate, Text } from './schemas.js';
import { toAdminClosure } from './serializers.js';

// Owner closures (time off, holidays), mounted under /admin. Alignment and
// "ends in the future" depend on settings and the clock, so the service checks them.
export function adminClosuresRouter({ booking, idempotencyRepo, clock, writeLimit }) {
  const router = Router();
  const idem = [writeLimit, idempotency({ repo: idempotencyRepo, clock })];

  // cancelAppointments (follow-up D): the appointments the owner saw in the 409 and agreed to cancel
  const cancelAppointments = z.strictObject({
    appointmentIds: z
      .array(Id)
      .min(1)
      .max(50)
      .refine((ids) => new Set(ids).size === ids.length, 'must not repeat an id'),
    notifyClient: z.boolean(),
  });
  const createBody = z.strictObject({ startAt: Instant, endAt: Instant, publicLabel: Text(60).optional(), reason: Text(300).optional(), cancelAppointments: cancelAppointments.optional(), holidayKey: LocalDate.optional() });

  router.post('/closures', validate({ body: createBody }), idem, async (req, res) => {
    const input = req.valid.body;
    const { body } = await booking.createClosure({
      actor: { type: 'owner', clerkUserId: req.auth.userId },
      startAt: input.startAt,
      endAt: input.endAt,
      publicLabel: input.publicLabel ?? '',
      reason: input.reason ?? '',
      cancelAppointments: input.cancelAppointments ?? null,
      holidayKey: input.holidayKey ?? null,
      idempotency: req.idempotency,
      requestId: req.id,
      respond: ({ closure, cancelledAppointmentIds, standbyRemoved }) => ({ ...toAdminClosure(closure), cancelledAppointmentIds, standbyRemoved }),
    });
    res.status(201).json(body);
  });

  router.delete('/closures/:id', validate({ params: z.strictObject({ id: Id }) }), async (req, res) => {
    await booking.deleteClosure({ actor: { type: 'owner', clerkUserId: req.auth.userId }, closureId: req.valid.params.id, requestId: req.id });
    res.status(204).end();
  });

  return router;
}

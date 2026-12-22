import { Router } from 'express';
import { z } from 'zod';
import { idempotency } from '../middleware/idempotency.js';
import { validate } from '../middleware/validate.js';
import { Id, Instant } from './schemas.js';
import { toAdminHold } from './serializers.js';

// "Hold while I call" (04 §2), mounted under /admin. Only creating a hold takes
// an Idempotency-Key; repeating an extend or release is a 409, never a double effect.
export function adminHoldsRouter({ booking, idempotencyRepo, clock, writeLimit }) {
  const router = Router();
  const idem = [writeLimit, idempotency({ repo: idempotencyRepo, clock })];
  const byId = validate({ params: z.strictObject({ id: Id }), body: z.strictObject({}) });

  router.post('/holds', validate({ body: z.strictObject({ serviceId: Id, startAt: Instant, standbyEntryId: Id.optional() }) }), idem, async (req, res) => {
    const input = req.valid.body;
    const { body } = await booking.createHold({
      actor: { type: 'owner', clerkUserId: req.auth.userId },
      serviceId: input.serviceId,
      startAt: input.startAt,
      standbyEntryId: input.standbyEntryId ?? null,
      idempotency: req.idempotency,
      requestId: req.id,
      respond: ({ hold }) => ({ hold: toAdminHold(hold) }),
    });
    res.status(201).json(body);
  });

  for (const action of ['extend', 'release']) {
    router.post(`/holds/:id/${action}`, byId, async (req, res) => {
      const change = action === 'extend' ? booking.extendHold : booking.releaseHold;
      const { hold } = await change({ actor: { type: 'owner', clerkUserId: req.auth.userId }, holdId: req.valid.params.id, requestId: req.id });
      res.json({ hold: toAdminHold(hold) });
    });
  }

  // Active holds are few (each lasts minutes), so the list is never paged
  router.get('/holds', validate({ query: z.strictObject({ active: z.literal('true') }) }), async (req, res) => {
    const holds = await booking.listActiveHolds();
    res.json({ data: holds.map(toAdminHold), nextCursor: null });
  });

  return router;
}

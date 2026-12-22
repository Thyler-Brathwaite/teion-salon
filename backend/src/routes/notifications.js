import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { Cursor, Id, Limit } from './schemas.js';
import { toAdminNotification } from './serializers.js';
import { EMAIL_CAUSES } from '../domain/emailCauses.js';

// Owner email outbox (failed emails by default), mounted under /admin.
export function adminNotificationsRouter({ notifications, problems }) {
  const router = Router();

  const listQuery = z.strictObject({
    status: z.enum(['pending', 'processing', 'sent', 'skipped', 'dead']).default('dead'),
    limit: Limit.default(50),
    cursor: Cursor.optional(),
  });
  router.get('/notifications', validate({ query: listQuery }), async (req, res) => {
    const { rows, nextCursor } = await notifications.list(req.valid.query);
    res.json({ data: rows.map(toAdminNotification), nextCursor });
  });

  // B6c (F7B-E): Retry all for one cause, at most 100 a call
  if (problems) {
    router.post('/notifications/retry', validate({ body: z.strictObject({ cause: z.enum(EMAIL_CAUSES) }) }), async (req, res) => {
      res.json(await problems.retryCause({ actor: { type: 'owner', clerkUserId: req.auth.userId }, cause: req.valid.body.cause, requestId: req.id }));
    });
  }

  router.post('/notifications/:id/retry', validate({ params: z.strictObject({ id: Id }), body: z.strictObject({}) }), async (req, res) => {
    const row = await notifications.retry({ actor: { type: 'owner', clerkUserId: req.auth.userId }, id: req.valid.params.id, requestId: req.id });
    res.json(toAdminNotification(row));
  });

  return router;
}

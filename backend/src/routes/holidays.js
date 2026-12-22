import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { LocalDate } from './schemas.js';

// Public holidays (01 §3.50), mounted under /admin: "Keep open" from Today › Needs you. Repeating it changes
// nothing, so it takes no Idempotency-Key; it still counts against the write limit.
export function adminHolidaysRouter({ holidays, writeLimit }) {
  const router = Router();
  router.post('/holidays/:date/keep-open', writeLimit, validate({ params: z.strictObject({ date: LocalDate }) }), async (req, res) => {
    await holidays.keepOpen({ actor: { type: 'owner', clerkUserId: req.auth.userId }, date: req.valid.params.date, requestId: req.id });
    res.status(204).end();
  });
  return router;
}

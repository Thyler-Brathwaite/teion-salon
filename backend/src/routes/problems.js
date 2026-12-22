import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { Id } from './schemas.js';

const iso = (d) => (d ? new Date(d).toISOString() : null);

const toAdminProblem = (row) => ({
  id: String(row._id),
  kind: row.kind,
  area: row.area,
  errName: row.errName ?? null,
  errCode: row.errCode ?? null,
  count: row.count,
  people: row.people?.length ?? 0,
  firstSeenAt: iso(row.firstSeenAt),
  lastSeenAt: iso(row.lastSeenAt),
  seenAt: iso(row.seenAt),
  lastRequestId: row.lastRequestId ?? null,
});

// Never the address (F7B-D)
const toFailedEmail = (row) => ({
  id: String(row._id),
  eventType: row.eventType,
  recipientKind: row.recipient?.kind ?? null,
  lastError: row.lastError ?? null,
  attempts: row.attempts,
  createdAt: iso(row.createdAt),
});

// The Problems page (B6c), mounted under /admin.
export function adminProblemsRouter({ problems }) {
  const router = Router();
  const actorOf = (req) => ({ type: 'owner', clerkUserId: req.auth.userId });

  router.get('/problems', validate({ query: z.strictObject({}) }), async (req, res) => {
    const { emailGroups, problems: rows, unseen } = await problems.overview();
    res.json({
      emailGroups: emailGroups.map((g) => ({ cause: g.cause, count: g.count, lastAt: iso(g.lastAt), latest: g.latest.map(toFailedEmail) })),
      problems: rows.map(toAdminProblem),
      unseen,
    });
  });

  router.post('/problems/:id/seen', validate({ params: z.strictObject({ id: Id }), body: z.strictObject({}) }), async (req, res) => {
    const row = await problems.markSeen({ actor: actorOf(req), id: req.valid.params.id, requestId: req.id });
    res.json(toAdminProblem(row));
  });

  return router;
}

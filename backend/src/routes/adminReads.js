import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { Cursor, Id, Limit, LocalDate } from './schemas.js';
import { toAdminAuditRow, toAdminClosure } from './serializers.js';

// The owner's read-only views (B6B-I/J/K), mounted under /admin (owner guard in app.js).

// The entity types the code writes to the audit log
export const AUDIT_ENTITY_TYPES = ['appointment', 'client', 'closure', 'hold', 'standby', 'new_client_window', 'outbox', 'service', 'settings', 'openingHours', 'problem', 'regulars_link'];

const dayNumber = (value) => Date.parse(`${value}T00:00:00Z`) / 86_400_000;
const rangeCheck = (query, ctx) => {
  if (query.from && query.to && dayNumber(query.to) < dayNumber(query.from)) ctx.addIssue({ code: 'custom', path: ['to'], message: 'must not be before from' });
};

const iso = (d) => (d ? new Date(d).toISOString() : null);

export function adminReadsRouter({ adminQueries, freed }) {
  const router = Router();

  if (freed) {
    router.get('/freed', validate({ query: z.strictObject({}) }), async (req, res) => {
      const rows = await freed.list();
      res.json({
        data: rows.map(({ appointment: a, stillFree, canHold, candidates, hold }) => ({
          appointmentId: String(a._id),
          service: { id: String(a.service.serviceId), name: a.service.name },
          startAt: iso(a.startAt),
          endAt: iso(a.endAt),
          salonDate: a.salonDate,
          cancelledAt: iso(a.cancellation?.at),
          stillFree,
          canHold,
          candidates,
          hold: hold ? { id: String(hold._id), expiresAt: iso(hold.expiresAt), extendedOnce: Boolean(hold.extendedOnce) } : null,
        })),
      });
    });
  }

  const ClosuresQuery = z.strictObject({ from: LocalDate.optional(), to: LocalDate.optional() }).superRefine(rangeCheck);
  router.get('/closures', validate({ query: ClosuresQuery }), async (req, res) => {
    res.json({ data: (await adminQueries.listClosures(req.valid.query)).map(toAdminClosure) });
  });

  const AuditQuery = z
    .strictObject({ entityType: z.enum(AUDIT_ENTITY_TYPES).optional(), entityId: Id.optional(), from: LocalDate.optional(), to: LocalDate.optional(), limit: Limit, cursor: Cursor.optional() })
    .superRefine(rangeCheck);
  router.get('/audit', validate({ query: AuditQuery }), async (req, res) => {
    const { data, nextCursor } = await adminQueries.listAudit({ query: req.valid.query });
    res.json({ data: data.map(toAdminAuditRow), nextCursor });
  });

  router.get('/summary', validate({ query: z.strictObject({}) }), async (req, res) => {
    res.json(await adminQueries.summary());
  });

  return router;
}

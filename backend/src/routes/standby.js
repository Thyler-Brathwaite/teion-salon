import { Router } from 'express';
import { z } from 'zod';
import { idempotency } from '../middleware/idempotency.js';
import { validate } from '../middleware/validate.js';
import { Cursor, Id, Limit, LocalDate, PartOfDay, Text } from './schemas.js';
import { toAdminStandby, toCustomerStandby } from './serializers.js';

// Customer standby routes, mounted under /me. Identity comes from the token only.
export function meStandbyRouter({ standby, idempotencyRepo, clock, writeLimit }) {
  const router = Router();
  const actor = (req) => ({ type: 'client', clerkUserId: req.auth.userId });

  router.get('/standby', validate({ query: z.strictObject({}) }), async (req, res) => {
    const entries = await standby.listOwn({ clerkUserId: req.auth.userId });
    res.json({ data: entries.map(toCustomerStandby) });
  });

  const joinBody = z.strictObject({ serviceId: Id, preferredDate: LocalDate, partOfDay: PartOfDay.optional(), note: Text(200).optional() });
  router.post('/standby', validate({ body: joinBody }), writeLimit, idempotency({ repo: idempotencyRepo, clock }), async (req, res) => {
    const { body } = await standby.join({
      actor: actor(req),
      clientFilter: { clerkUserId: req.auth.userId },
      serviceId: req.valid.body.serviceId,
      preferredDate: req.valid.body.preferredDate,
      partOfDay: req.valid.body.partOfDay,
      note: req.valid.body.note ?? '',
      idempotency: req.idempotency,
      requestId: req.id,
      respond: ({ entry }) => toCustomerStandby(entry),
    });
    res.status(201).json(body);
  });

  router.delete('/standby/:id', validate({ params: z.strictObject({ id: Id }) }), writeLimit, async (req, res) => {
    await standby.leave({ actor: actor(req), clerkUserId: req.auth.userId, entryId: req.valid.params.id, requestId: req.id });
    res.status(204).end();
  });

  return router;
}

// Owner standby routes, mounted under /admin (owner guard applied in app.js).
export function adminStandbyRouter({ standby, idempotencyRepo, clock, writeLimit }) {
  const router = Router();
  const actor = (req) => ({ type: 'owner', clerkUserId: req.auth.userId });
  const byId = z.strictObject({ id: Id });
  const present = ({ entry, client }) => toAdminStandby(entry, client);

  const listQuery = z.strictObject({
    serviceId: Id.optional(),
    dateFrom: LocalDate.optional(),
    dateTo: LocalDate.optional(),
    status: z.enum(['waiting', 'booked', 'removed', 'expired']).optional(),
    limit: Limit,
    cursor: Cursor.optional(),
  });
  router.get('/standby', validate({ query: listQuery }), async (req, res) => {
    const { data, nextCursor } = await standby.listAdmin({ query: req.valid.query });
    res.json({ data: data.map(present), nextCursor });
  });

  router.get('/appointments/:id/standby-candidates', validate({ params: byId }), async (req, res) => {
    const data = await standby.candidatesFor({ appointmentId: req.valid.params.id });
    res.json({ data: data.map(present) });
  });

  const addBody = z.strictObject({ clientId: Id, serviceId: Id, preferredDate: LocalDate, partOfDay: PartOfDay.optional(), note: Text(200).optional() });
  router.post('/standby', validate({ body: addBody }), writeLimit, idempotency({ repo: idempotencyRepo, clock }), async (req, res) => {
    const { body } = await standby.join({
      actor: actor(req),
      clientFilter: { _id: req.valid.body.clientId },
      serviceId: req.valid.body.serviceId,
      preferredDate: req.valid.body.preferredDate,
      partOfDay: req.valid.body.partOfDay,
      note: req.valid.body.note ?? '',
      idempotency: req.idempotency,
      requestId: req.id,
      respond: present,
    });
    res.status(201).json(body);
  });

  router.delete('/standby/:id', validate({ params: byId }), writeLimit, async (req, res) => {
    const removed = await standby.leave({ actor: actor(req), entryId: req.valid.params.id, requestId: req.id });
    const [item] = await standby.attachClients([removed]);
    res.json(present(item));
  });

  return router;
}

import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { idempotency } from '../middleware/idempotency.js';
import { ClearableText, Cursor, HistoryQuery, Id, Limit, Phone, Search, Text } from './schemas.js';
import { toAdminAppointment, toAdminClient } from './serializers.js';

const Email = z.email().max(254).transform((value) => value.toLowerCase());
const Tier = z.enum(['new', 'returning']);
const STATUS_ACTION = { approved: 'reinstate', suspended: 'suspend', pending: 'reopen' };

// Owner client management, mounted under /admin (owner guard applied in app.js).
export function adminClientsRouter({ clients, booking, idempotencyRepo, clock, writeLimit }) {
  const router = Router();
  const byId = z.strictObject({ id: Id });
  const actorOf = (req) => ({ type: 'owner', clerkUserId: req.auth.userId });

  const listQuery = z.strictObject({
    q: Search.optional(),
    status: z.enum(['pending', 'approved', 'rejected', 'suspended']).optional(),
    tier: Tier.optional(),
    limit: Limit,
    cursor: Cursor.optional(),
  });

  router.get('/clients', validate({ query: listQuery }), async (req, res) => {
    const { data, nextCursor } = await clients.list(req.valid.query);
    res.json({ data: data.map(toAdminClient), nextCursor });
  });

  const createBody = z.strictObject({
    firstName: Text(50),
    lastName: Text(50),
    phone: Phone.optional(),
    email: Email.optional(),
    tier: Tier,
    ownerNotes: Text(2000).optional(),
  });

  // A retry after a dropped connection can't add the client twice (B6c, F7B-Q)
  router.post('/clients', validate({ body: createBody }), writeLimit, idempotency({ repo: idempotencyRepo, clock }), async (req, res) => {
    const { body } = await clients.createWalkIn({ actor: actorOf(req), fields: req.valid.body, requestId: req.id, idempotency: req.idempotency, respond: toAdminClient });
    res.status(201).json(body);
  });

  router.get('/clients/:id', validate({ params: byId }), async (req, res) => {
    const { client, possibleMatches } = await clients.detail(req.valid.params.id);
    res.json({ client: toAdminClient(client), possibleMatches: possibleMatches.map(toAdminClient) });
  });

  router.get('/clients/:id/appointments', validate({ params: byId, query: HistoryQuery }), async (req, res) => {
    const { data, nextCursor, client, settings, now } = await booking.listOwnerHistory({ clientId: req.valid.params.id, query: req.valid.query });
    res.json({ data: data.map((appointment) => toAdminAppointment(appointment, client, { now, settings })), nextCursor });
  });

  const patchBody = z
    .strictObject({
      firstName: Text(50).optional(),
      lastName: Text(50).optional(),
      phone: Phone.optional(),
      email: Email.optional(),
      ownerNotes: ClearableText(2000).optional(),
      version: z.number().int().min(0),
    })
    .refine((v) => Object.keys(v).length > 1, 'at least one field is required');

  router.patch('/clients/:id', validate({ params: byId, body: patchBody }), async (req, res) => {
    const { version, ...fields } = req.valid.body;
    const client = await clients.update({ actor: actorOf(req), id: req.valid.params.id, version, fields, requestId: req.id });
    res.json(toAdminClient(client));
  });

  const decide = (action) => async (req, res) => {
    const { client } = await clients.changeStatus({ actor: actorOf(req), id: req.valid.params.id, action, reason: req.valid.body.reason, requestId: req.id });
    res.json(toAdminClient(client));
  };
  router.post('/clients/:id/approve', validate({ params: byId, body: z.strictObject({}) }), decide('approve'));
  router.post('/clients/:id/reject', validate({ params: byId, body: z.strictObject({ reason: Text(300).optional() }) }), decide('reject'));

  const statusBody = z.strictObject({ status: z.enum(['approved', 'suspended', 'pending']), reason: Text(300) });
  router.post('/clients/:id/status', validate({ params: byId, body: statusBody }), async (req, res) => {
    const { client, upcoming, now, settings } = await clients.changeStatus({
      actor: actorOf(req),
      id: req.valid.params.id,
      action: STATUS_ACTION[req.valid.body.status],
      reason: req.valid.body.reason,
      requestId: req.id,
    });
    const body = toAdminClient(client);
    if (upcoming) body.upcomingAppointments = upcoming.map((a) => toAdminAppointment(a, client, { now, settings }));
    res.json(body);
  });

  router.post('/clients/:id/tier', validate({ params: byId, body: z.strictObject({ tier: Tier }) }), async (req, res) => {
    const client = await clients.changeTier({ actor: actorOf(req), id: req.valid.params.id, tier: req.valid.body.tier, requestId: req.id });
    res.json(toAdminClient(client));
  });

  router.post('/clients/:id/link', validate({ params: byId, body: z.strictObject({ fromClientId: Id }) }), async (req, res) => {
    const { client } = await booking.linkClients({ actor: actorOf(req), targetId: req.valid.params.id, sourceId: req.valid.body.fromClientId, requestId: req.id });
    res.json(toAdminClient(client));
  });

  return router;
}

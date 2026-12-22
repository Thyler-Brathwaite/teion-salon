import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { Id, Instant, Text } from './schemas.js';
import { toAdminWindow } from './serializers.js';

// Owner new-client windows (04 §8), mounted under /admin. Overlap and
// opensAt < closesAt need the stored windows, so the service checks them.
export function adminWindowsRouter({ windows }) {
  const router = Router();
  const byId = z.strictObject({ id: Id });
  const actorOf = (req) => ({ type: 'owner', clerkUserId: req.auth.userId });
  const MaxClients = z.number().int().min(1).max(500);

  router.get('/new-client-windows', validate({ query: z.strictObject({}) }), async (req, res) => {
    res.json({ data: (await windows.list()).map(toAdminWindow) });
  });

  const createBody = z.strictObject({ opensAt: Instant, closesAt: Instant, maxClients: MaxClients, active: z.boolean(), note: Text(200).optional() });
  router.post('/new-client-windows', validate({ body: createBody }), async (req, res) => {
    const window = await windows.create({ actor: actorOf(req), fields: req.valid.body, requestId: req.id });
    res.status(201).json(toAdminWindow(window));
  });

  const patchBody = z
    .strictObject({
      opensAt: Instant.optional(),
      closesAt: Instant.optional(),
      maxClients: MaxClients.optional(),
      active: z.boolean().optional(),
      note: Text(200).optional(),
      version: z.number().int().min(0),
    })
    .refine((v) => Object.keys(v).length > 1, 'at least one field is required');
  router.patch('/new-client-windows/:id', validate({ params: byId, body: patchBody }), async (req, res) => {
    const { version, ...fields } = req.valid.body;
    const window = await windows.update({ actor: actorOf(req), windowId: req.valid.params.id, fields, version, requestId: req.id });
    res.json(toAdminWindow(window));
  });

  router.delete('/new-client-windows/:id', validate({ params: byId }), async (req, res) => {
    const window = await windows.remove({ actor: actorOf(req), windowId: req.valid.params.id, requestId: req.id });
    res.json(toAdminWindow(window));
  });

  return router;
}

import { Router } from 'express';
import { z } from 'zod';
import { idempotency } from '../middleware/idempotency.js';
import { byUser, rateLimit } from '../middleware/rateLimit.js';
import { validate } from '../middleware/validate.js';
import { Phone, Text } from './schemas.js';
import { toCustomerClient } from './serializers.js';

// Identity, application and profile routes, mounted under /me.
export function meRouter({ clients, idempotencyRepo, clock, limiters, writeLimit }) {
  const router = Router();

  router.get('/', validate({ query: z.strictObject({}) }), async (req, res) => {
    const { user, client, eligibility } = await clients.getMe({ clerkUserId: req.auth.userId });
    res.json({
      user,
      client: client ? toCustomerClient(client) : null,
      eligibility: { ...eligibility, nextWindowOpensAt: eligibility.nextWindowOpensAt ? eligibility.nextWindowOpensAt.toISOString() : null },
    });
  });

  const JoinCode = z.string().max(200);
  const applicationBody = z.strictObject({
    firstName: Text(50),
    lastName: Text(50),
    phone: Phone,
    notes: Text(500).optional(),
    consent: z.literal(true),
    // The regulars' link (01 §3.58); whether it works is decided inside the transaction
    joinCode: JoinCode.optional(),
  });
  const applyLimit = rateLimit({ limiter: limiters.application, key: byUser, clock });

  router.post('/client-application', validate({ body: applicationBody }), applyLimit, idempotency({ repo: idempotencyRepo, clock }), async (req, res) => {
    const { firstName, lastName, phone, notes, joinCode } = req.valid.body;
    const { body } = await clients.apply({
      clerkUserId: req.auth.userId,
      firstName,
      lastName,
      phone,
      notes,
      joinCode,
      idempotency: req.idempotency,
      requestId: req.id,
      respond: ({ client }) => ({ client: toCustomerClient(client) }),
    });
    res.status(201).json(body);
  });

  // Someone who already has a record uses the link. Repeating it changes nothing, so it takes no Idempotency-Key.
  router.post('/join', writeLimit, validate({ body: z.strictObject({ code: JoinCode }) }), async (req, res) => {
    const client = await clients.joinWithLink({ clerkUserId: req.auth.userId, code: req.valid.body.code, requestId: req.id });
    res.json({ client: toCustomerClient(client) });
  });

  const profileBody = z
    .strictObject({ firstName: Text(50).optional(), lastName: Text(50).optional(), phone: Phone.optional() })
    .refine((v) => Object.keys(v).length > 0, 'at least one field is required');

  router.patch('/profile', validate({ body: profileBody }), async (req, res) => {
    const client = await clients.updateProfile({ clerkUserId: req.auth.userId, fields: req.valid.body });
    res.json(toCustomerClient(client));
  });

  return router;
}

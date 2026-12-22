import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { toPublicSalon, toPublicService } from './serializers.js';

// Public reads (04 §9): no sign-in, and a token is never read here, so a
// stale one in the browser cannot turn these into 401s. Browsers and proxies
// may keep the answer for a minute.
const cacheBriefly = (res) => res.set('Cache-Control', 'public, max-age=60');

export function publicRouter({ catalog }) {
  const router = Router();

  router.get('/salon', validate({ query: z.strictObject({}) }), async (req, res) => {
    const salon = await catalog.salon();
    cacheBriefly(res);
    res.json(toPublicSalon(salon));
  });

  const Kind = z.enum(['service', 'consultation']);
  router.get('/services', validate({ query: z.strictObject({ kind: Kind.optional() }) }), async (req, res) => {
    const rows = await catalog.services({ kind: req.valid.query.kind ?? null });
    cacheBriefly(res);
    res.json({ data: rows.map(toPublicService) });
  });

  return router;
}

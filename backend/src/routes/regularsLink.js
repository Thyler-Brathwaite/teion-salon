import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';

const toAdminLink = (link) => ({ link: link ? { code: link.code, works: link.works, expiresAt: link.expiresAt.toISOString() } : null });

// Teion's link for his regulars (01 §3.58), mounted under /admin. A repeated write does no harm (the last answer
// is the link that counts), so these take no Idempotency-Key; they still count against the write limit.
export function adminRegularsLinkRouter({ regularsLink, writeLimit }) {
  const router = Router();
  const empty = validate({ body: z.strictObject({}) });
  const write = (act) => async (req, res) => {
    res.json(toAdminLink(await act({ actor: { type: 'owner', clerkUserId: req.auth.userId }, requestId: req.id })));
  };

  router.get('/regulars-link', validate({ query: z.strictObject({}) }), async (req, res) => {
    res.json(toAdminLink(await regularsLink.get()));
  });
  router.post('/regulars-link', writeLimit, empty, write(regularsLink.make));
  router.post('/regulars-link/on', writeLimit, empty, write(regularsLink.turnOn));
  router.post('/regulars-link/off', writeLimit, empty, write(regularsLink.turnOff));
  return router;
}

// Anyone may ask whether a code works. A POST, so the code is never in a logged path; any text is an answer, not
// an error, because a link can arrive cut short.
export function publicRegularsLinkRouter({ regularsLink }) {
  const router = Router();
  router.post('/regulars-link/check', validate({ body: z.strictObject({ code: z.string().max(200) }) }), async (req, res) => {
    res.json({ works: await regularsLink.check(req.valid.body.code) });
  });
  return router;
}

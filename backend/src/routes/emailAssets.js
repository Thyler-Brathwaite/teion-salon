import { fileURLToPath } from 'node:url';
import { Router } from 'express';

// The emails' logo (plan 2026-11-27-email-look, R-F). Public and static: no auth, no rate limit
// (Gmail's image proxy fetches from shared Google addresses). Helmet's same-origin resource
// policy would stop some inboxes loading it, so this route opens it to every origin.
const LOGO = fileURLToPath(new URL('../../assets/email-logo.png', import.meta.url));
const WEEK_SECONDS = 604_800;

export function emailAssetsRouter() {
  const router = Router();
  router.get('/email/logo.png', (req, res, next) => {
    res.set('Cross-Origin-Resource-Policy', 'cross-origin');
    res.sendFile(LOGO, { maxAge: WEEK_SECONDS * 1000, headers: { 'Content-Type': 'image/png' } }, (err) => {
      if (err) next(err);
    });
  });
  return router;
}

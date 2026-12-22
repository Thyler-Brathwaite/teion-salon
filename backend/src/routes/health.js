import { Router } from 'express';
import { serviceUnavailable } from '../lib/errors.js';

// /health is liveness: always 200 so Render doesn't restart-loop during a database
// outage. /ready reports whether the database answers (FM-1).
export function healthRouter({ db }) {
  const router = Router();
  router.get('/health', (req, res) => res.json({ status: 'ok' }));
  router.get('/ready', async (req, res) => {
    try {
      await db.ping();
    } catch {
      throw serviceUnavailable();
    }
    res.json({ status: 'ready' });
  });
  return router;
}

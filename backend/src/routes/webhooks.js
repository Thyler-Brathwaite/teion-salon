import { Router } from 'express';
import { verifyWebhook } from '@clerk/backend/webhooks';
import { serviceUnavailable } from '../lib/errors.js';
import { domainError } from '../domain/domainErrors.js';

// POST /api/v1/webhooks/clerk (04 §8). Authenticated by the signature alone.
export function clerkWebhookRouter({ clients, webhookSecret }) {
  const router = Router();
  router.post('/', async (req, res, next) => {
    try {
      if (!webhookSecret) throw serviceUnavailable();
      const eventId = req.get('svix-id');
      const headers = { 'svix-id': eventId ?? '', 'svix-timestamp': req.get('svix-timestamp') ?? '', 'svix-signature': req.get('svix-signature') ?? '' };
      let event;
      try {
        if (!Buffer.isBuffer(req.body)) throw new Error('not raw');
        const request = new Request('https://webhooks.invalid/clerk', { method: 'POST', headers, body: req.body });
        event = await verifyWebhook(request, { signingSecret: webhookSecret });
      } catch {
        throw domainError('WEBHOOK_SIGNATURE_INVALID');
      }
      await clients.applyClerkEvent({ eventId, event, requestId: req.id });
      res.json({ received: true });
    } catch (err) {
      next(err);
    }
  });
  return router;
}

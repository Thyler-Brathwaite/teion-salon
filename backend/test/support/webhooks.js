import { createHmac, randomUUID } from 'node:crypto';

// Signs an event the way Clerk (Standard Webhooks) does. The timestamp is the
// real clock because the library checks its tolerance against Date.now().
export function signClerkEvent(event, { secret, id = `msg_${randomUUID()}`, timestamp = Math.floor(Date.now() / 1000) }) {
  const body = JSON.stringify(event);
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const signature = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64');
  return {
    headers: { 'svix-id': id, 'svix-timestamp': String(timestamp), 'svix-signature': `v1,${signature}`, 'content-type': 'application/json' },
    body,
  };
}

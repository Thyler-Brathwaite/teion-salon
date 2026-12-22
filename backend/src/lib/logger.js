import pino from 'pino';

// Credentials and personal data never reach the logs (07 §5.9).
const REDACT = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["svix-id"]',
  'req.headers["svix-timestamp"]',
  'req.headers["svix-signature"]',
  'res.headers["set-cookie"]',
  '*.email',
  '*.phone',
  '*.notes',
  '*.reason',
];

export function createLogger({ level = 'info', destination } = {}) {
  return pino({ level, redact: { paths: REDACT, censor: '[redacted]' } }, destination);
}

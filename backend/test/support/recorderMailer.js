import { MailerError } from '../../src/lib/resendMailer.js';

// Test double for the mailer. Mimics Resend's idempotency: a repeated key returns the first id.
export function createRecorderMailer() {
  const calls = [];
  const delivered = new Map();
  const failures = [];
  let counter = 0;

  return {
    calls,
    delivered,
    failNext(kind, status = null, times = 1) {
      for (let i = 0; i < times; i += 1) failures.push({ kind, status });
    },
    async send(message) {
      calls.push(message);
      const failure = failures.shift();
      if (failure) throw new MailerError(`recorder ${failure.kind}`, failure.kind, failure.status);
      const earlier = delivered.get(message.idempotencyKey);
      if (earlier) return { id: earlier.id };
      counter += 1;
      const id = `em_${counter}`;
      delivered.set(message.idempotencyKey, { id, ...message });
      return { id };
    },
  };
}

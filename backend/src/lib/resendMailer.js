// Minimal Resend client (no SDK). One POST per send; failures are classified for the outbox sender.
export class MailerError extends Error {
  name = 'MailerError';

  constructor(message, kind, status = null) {
    super(message);
    this.kind = kind; // 'permanent' | 'transient' | 'already_sent'
    this.status = status;
  }
}

const classify = (status, name) => {
  if (status === 409 && name === 'invalid_idempotent_request') return 'already_sent';
  if (status === 400 || status === 422) return 'permanent';
  return 'transient';
};

// replyTo: where a client's reply goes; without it, to the sending address, which has no inbox
export function createResendMailer({ apiKey, from, replyTo = null, fetch = globalThis.fetch, timeoutMs = 10_000 }) {
  return {
    async send({ to, subject, html, text, idempotencyKey }) {
      let response;
      try {
        response = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            'Idempotency-Key': idempotencyKey,
          },
          body: JSON.stringify({ from, to: [to], subject, html, text, ...(replyTo ? { reply_to: replyTo } : {}) }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        // Never include err.message: it may echo the URL or headers.
        throw new MailerError(`resend request failed: ${err?.name ?? 'Error'}`.slice(0, 200), 'transient', null);
      }

      let body = null;
      try {
        body = await response.json();
      } catch {
        // non-JSON body: classify by status alone
      }
      if (response.status === 200) return { id: body?.id ?? null };

      const name = typeof body?.name === 'string' ? body.name : 'unknown';
      throw new MailerError(`resend ${response.status}: ${name}`.slice(0, 200), classify(response.status, name), response.status);
    },
  };
}

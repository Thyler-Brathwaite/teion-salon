import { describe, it, expect, vi } from 'vitest';
import { createResendMailer, MailerError } from '../../src/lib/resendMailer.js';

const apiKey = 're_secretKey987';
const message = { to: 'a@b.c', subject: 'Hi', html: '<p>Hi</p>', text: 'Hi', idempotencyKey: 'k1' };

const reply = (status, body) => vi.fn().mockResolvedValue({ status, ok: status >= 200 && status < 300, json: async () => body });
const mailerWith = (fetch) => createResendMailer({ apiKey, from: 'Salon <s@example.com>', fetch });
const failureOf = async (fetch) => {
  try {
    await mailerWith(fetch).send(message);
  } catch (err) {
    return err;
  }
  throw new Error('expected a throw');
};

describe('createResendMailer', () => {
  it('posts the email with the key, idempotency header and a one-element to list', async () => {
    const fetch = reply(200, { id: 'em_1' });
    await expect(mailerWith(fetch).send(message)).resolves.toEqual({ id: 'em_1' });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe(`Bearer ${apiKey}`);
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(init.headers['Idempotency-Key']).toBe('k1');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(init.body)).toEqual({ from: 'Salon <s@example.com>', to: ['a@b.c'], subject: 'Hi', html: '<p>Hi</p>', text: 'Hi' });
  });

  it("EML-08: a reply goes to the salon's own address when one is set, and the field is absent otherwise", async () => {
    const fetch = reply(200, { id: 'em_1' });
    await createResendMailer({ apiKey, from: 'Salon <s@example.com>', replyTo: 'teion@example.com', fetch }).send(message);
    await mailerWith(fetch).send(message);
    const bodies = fetch.mock.calls.map(([, init]) => JSON.parse(init.body));
    expect(bodies[0].reply_to).toBe('teion@example.com');
    expect(bodies[1]).not.toHaveProperty('reply_to');
  });

  it('treats 400 and 422 as permanent', async () => {
    for (const status of [400, 422]) {
      const err = await failureOf(reply(status, { name: 'validation_error' }));
      expect(err).toBeInstanceOf(MailerError);
      expect(err.kind).toBe('permanent');
      expect(err.status).toBe(status);
    }
  });

  it('treats 500, 429, 401 and 403 as transient', async () => {
    for (const status of [500, 429, 401, 403]) {
      const err = await failureOf(reply(status, { name: 'x' }));
      expect(err.kind).toBe('transient');
      expect(err.status).toBe(status);
    }
  });

  it('409 invalid_idempotent_request means already sent', async () => {
    const err = await failureOf(reply(409, { name: 'invalid_idempotent_request' }));
    expect(err.kind).toBe('already_sent');
    expect(err.status).toBe(409);
  });

  it('409 concurrent_idempotent_requests is transient', async () => {
    expect((await failureOf(reply(409, { name: 'concurrent_idempotent_requests' }))).kind).toBe('transient');
  });

  it('a non-JSON error body still classifies', async () => {
    const fetch = vi.fn().mockResolvedValue({ status: 502, ok: false, json: async () => { throw new Error('bad json'); } });
    const err = await failureOf(fetch);
    expect(err.kind).toBe('transient');
    expect(err.status).toBe(502);
  });

  it('a rejected fetch is transient with no status', async () => {
    const err = await failureOf(vi.fn().mockRejectedValue(new Error(`connect failed for ${apiKey} a@b.c`)));
    expect(err.kind).toBe('transient');
    expect(err.status).toBeNull();
  });

  it('error messages never contain the API key or the address', async () => {
    for (const fetch of [reply(422, { name: 'validation_error', message: `bad ${apiKey} a@b.c` }), vi.fn().mockRejectedValue(new Error(`${apiKey} a@b.c`))]) {
      const err = await failureOf(fetch);
      expect(err.message).not.toContain(apiKey);
      expect(err.message).not.toContain('a@b.c');
    }
    expect((await failureOf(reply(422, { name: 'validation_error' }))).message).toBe('resend 422: validation_error');
  });
});

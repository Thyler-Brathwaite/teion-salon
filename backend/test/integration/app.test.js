import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { Router } from 'express';
import { z } from 'zod';
import { buildApp, buildBookingApp, OWNER, CUSTOMER } from '../support/buildApp.js';
import { productionEnv } from '../support/env.js';
import { startDb } from '../support/db.js';
import { createLogCapture } from '../support/logCapture.js';
import { createLogger } from '../../src/lib/logger.js';
import { createMemoryLimiter } from '../../src/lib/rateLimiters.js';
import { createFixedClock } from '../../src/lib/clock.js';
import { validate } from '../../src/middleware/validate.js';

const API = '/api/v1';

// Probe routes stand in for the real /me and /admin routes that arrive in later steps.
function probeRouter() {
  const router = Router();
  router.get('/probe', (req, res) => res.json({ userId: req.auth.userId }));
  router.post('/probe', (req, res) => res.status(201).json({ received: true }));
  return router;
}

const withProbes = (overrides = {}) =>
  buildApp({ ...overrides, deps: { routers: { me: probeRouter(), admin: probeRouter() }, ...overrides.deps } });

const expectEnvelope = (res, status, code) => {
  expect(res.status).toBe(status);
  expect(Object.keys(res.body)).toEqual(['error']);
  expect(res.body.error.code).toBe(code);
  expect(typeof res.body.error.message).toBe('string');
  expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
};

describe('public endpoints', () => {
  it('AUTH-01: /health answers 200 without a token', async () => {
    const res = await request(buildApp().app).get(`${API}/health`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('/ready answers 200 when the database responds', async () => {
    const res = await request(buildApp().app).get(`${API}/ready`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ready' });
  });

  it('F-DB-01: /ready answers 503 and /health stays 200 when the database is unreachable', async () => {
    const db = { ping: async () => Promise.reject(Object.assign(new Error('down'), { name: 'MongoServerSelectionError' })) };
    const { app } = buildApp({ deps: { db } });
    expectEnvelope(await request(app).get(`${API}/ready`), 503, 'SERVICE_UNAVAILABLE');
    expect((await request(app).get(`${API}/health`)).status).toBe(200);
  });

  it('unknown routes get a 404 NOT_FOUND envelope', async () => {
    expectEnvelope(await request(buildApp().app).get(`${API}/nope`), 404, 'NOT_FOUND');
  });

  it('every response carries a unique X-Request-Id', async () => {
    const { app } = buildApp();
    const a = await request(app).get(`${API}/health`);
    const b = await request(app).get(`${API}/health`);
    expect(a.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(a.headers['x-request-id']).not.toBe(b.headers['x-request-id']);
  });
});

describe('authentication and authorization', () => {
  const protectedPaths = [
    ['get', `${API}/me`],
    ['get', `${API}/me/probe`],
    ['post', `${API}/me/appointments`],
    ['get', `${API}/admin/probe`],
    ['get', `${API}/admin/appointments`],
    ['post', `${API}/admin/clients/abc/approve`],
    ['post', `${API}/me/client-application`],
    ['patch', `${API}/me/profile`],
    ['get', `${API}/me/appointments`],
    ['get', `${API}/me/standby`],
    ['post', `${API}/me/standby`],
    ['delete', `${API}/me/standby/abc`],
    ['get', `${API}/admin/clients`],
    ['post', `${API}/admin/clients`],
    ['get', `${API}/admin/clients/abc`],
    ['get', `${API}/admin/clients/abc/appointments`],
    ['patch', `${API}/admin/clients/abc`],
    ['post', `${API}/admin/clients/abc/reject`],
    ['post', `${API}/admin/clients/abc/status`],
    ['post', `${API}/admin/clients/abc/tier`],
    ['post', `${API}/admin/clients/abc/link`],
    ['get', `${API}/admin/new-client-windows`],
    ['post', `${API}/admin/new-client-windows`],
    ['patch', `${API}/admin/new-client-windows/abc`],
    ['delete', `${API}/admin/new-client-windows/abc`],
    ['get', `${API}/admin/standby`],
    ['post', `${API}/admin/standby`],
    ['delete', `${API}/admin/standby/abc`],
    ['get', `${API}/admin/appointments/abc/standby-candidates`],
  ];

  it.each(protectedPaths)('AUTH-03: %s %s without a token → 401 UNAUTHENTICATED, no data', async (method, path) => {
    const res = await request(withProbes().app)[method](path);
    expectEnvelope(res, 401, 'UNAUTHENTICATED');
  });

  it.each(protectedPaths.filter(([, path]) => path.includes('/admin')))(
    'AUTH-06: a signed-in non-owner calling %s %s → 403 FORBIDDEN, no data',
    async (method, path) => {
      const res = await request(withProbes().app)[method](path).set('x-test-user', CUSTOMER);
      expectEnvelope(res, 403, 'FORBIDDEN');
    },
  );

  describe('webhook route', () => {
    let ctx;
    beforeAll(async () => {
      ctx = await startDb();
    });
    afterAll(async () => {
      await ctx?.stop();
    });

    it('AUTH-03 (webhook): POST /webhooks/clerk with no token and an unsigned body is 400 WEBHOOK_SIGNATURE_INVALID, never 401', async () => {
      const { app } = await buildBookingApp(ctx);
      const res = await request(app).post(`${API}/webhooks/clerk`).set('content-type', 'application/json').send('{}');
      expectEnvelope(res, 400, 'WEBHOOK_SIGNATURE_INVALID');
    });
  });

  it('AUTH-07: the owner passes the /admin guard', async () => {
    const res = await request(withProbes().app).get(`${API}/admin/probe`).set('x-test-user', OWNER);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ userId: OWNER });
  });

  it('a signed-in user reaches /me routes', async () => {
    const res = await request(withProbes().app).get(`${API}/me/probe`).set('x-test-user', CUSTOMER);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ userId: CUSTOMER });
  });

  it('AUTH-11: building the app with the fake auth adapter in production throws', () => {
    expect(() => buildApp({ env: productionEnv })).toThrow(/fake auth/i);
  });
});

describe('request validation', () => {
  function validatedApp(handler) {
    const router = Router();
    router.post(
      '/things',
      validate({ body: z.strictObject({ serviceId: z.string() }) }),
      handler,
    );
    router.get('/things', validate({ query: z.strictObject({ status: z.string().optional() }) }), handler);
    return buildApp({ deps: { routers: { me: router } } }).app;
  }

  it('SEC-01: an operator object in the body → 400 and the handler never runs', async () => {
    const handler = vi.fn((req, res) => res.json({}));
    const res = await request(validatedApp(handler))
      .post(`${API}/me/things`)
      .set('x-test-user', CUSTOMER)
      .send({ serviceId: { $gt: '' } });
    expectEnvelope(res, 400, 'VALIDATION_FAILED');
    expect(handler).not.toHaveBeenCalled();
  });

  it('SEC-01: an operator in the query string → 400 and the handler never runs', async () => {
    const handler = vi.fn((req, res) => res.json({}));
    const res = await request(validatedApp(handler)).get(`${API}/me/things?status[$ne]=x`).set('x-test-user', CUSTOMER);
    expectEnvelope(res, 400, 'VALIDATION_FAILED');
    expect(handler).not.toHaveBeenCalled();
  });

  it('unknown keys are rejected with field paths and without echoing values', async () => {
    const handler = vi.fn((req, res) => res.json({}));
    const res = await request(validatedApp(handler))
      .post(`${API}/me/things`)
      .set('x-test-user', CUSTOMER)
      .send({ serviceId: 'abc', clientId: 'someone-elses-id' });
    expectEnvelope(res, 400, 'VALIDATION_FAILED');
    expect(JSON.stringify(res.body)).not.toContain('someone-elses-id');
    expect(res.body.error.details.fields.length).toBeGreaterThan(0);
    expect(handler).not.toHaveBeenCalled();
  });

  it('valid input reaches the handler as req.valid', async () => {
    const res = await request(validatedApp((req, res) => res.json(req.valid.body)))
      .post(`${API}/me/things`)
      .set('x-test-user', CUSTOMER)
      .send({ serviceId: 'abc' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ serviceId: 'abc' });
  });

  it('malformed JSON → 400 VALIDATION_FAILED', async () => {
    const res = await request(withProbes().app)
      .post(`${API}/me/probe`)
      .set('x-test-user', CUSTOMER)
      .set('Content-Type', 'application/json')
      .send('{"serviceId":');
    expectEnvelope(res, 400, 'VALIDATION_FAILED');
  });

  it('SEC-07: a 25 kB body → 413 PAYLOAD_TOO_LARGE', async () => {
    const res = await request(withProbes().app)
      .post(`${API}/me/probe`)
      .set('x-test-user', CUSTOMER)
      .send({ notes: 'x'.repeat(25 * 1024) });
    expectEnvelope(res, 413, 'PAYLOAD_TOO_LARGE');
  });

  it('SEC-07: a text/plain body on a write → 415 UNSUPPORTED_MEDIA_TYPE', async () => {
    const res = await request(withProbes().app)
      .post(`${API}/me/probe`)
      .set('x-test-user', CUSTOMER)
      .set('Content-Type', 'text/plain')
      .send('hello');
    expectEnvelope(res, 415, 'UNSUPPORTED_MEDIA_TYPE');
  });

  it('a write with no body is allowed without a content type', async () => {
    const res = await request(withProbes().app).post(`${API}/me/probe`).set('x-test-user', CUSTOMER);
    expect(res.status).toBe(201);
  });
});

describe('rate limiting', () => {
  it('SEC-02: exceeding the limit → 429 RATE_LIMITED with Retry-After', async () => {
    const clock = createFixedClock('2026-11-02T12:00:00Z');
    const me = createMemoryLimiter({ limit: 2, windowMs: 60_000, clock });
    const { app } = withProbes({ clock, deps: { limiters: { public: me, me, admin: me } } });
    for (let i = 0; i < 2; i++) {
      expect((await request(app).get(`${API}/me/probe`).set('x-test-user', CUSTOMER)).status).toBe(200);
    }
    const res = await request(app).get(`${API}/me/probe`).set('x-test-user', CUSTOMER);
    expectEnvelope(res, 429, 'RATE_LIMITED');
    expect(res.headers['retry-after']).toBe('60');
  });

  it('signed-in limits are per user, not shared', async () => {
    const clock = createFixedClock('2026-11-02T12:00:00Z');
    const me = createMemoryLimiter({ limit: 1, windowMs: 60_000, clock });
    const { app } = withProbes({ clock, deps: { limiters: { public: me, me, admin: me } } });
    expect((await request(app).get(`${API}/me/probe`).set('x-test-user', 'user_a')).status).toBe(200);
    expect((await request(app).get(`${API}/me/probe`).set('x-test-user', 'user_b')).status).toBe(200);
  });

  it('SEC-02b: rotating a forged X-Forwarded-For does not escape the per-IP limit', async () => {
    const clock = createFixedClock('2026-11-02T12:00:00Z');
    const publicLimiter = createMemoryLimiter({ limit: 2, windowMs: 60_000, clock });
    const router = Router();
    router.get('/salon', (req, res) => res.json({ ok: true }));
    const { app } = buildApp({ clock, deps: { routers: { public: router }, limiters: { public: publicLimiter } } });
    const statuses = [];
    for (let i = 0; i < 3; i++) {
      // Render's proxy appends the real client address as the last entry.
      const res = await request(app).get(`${API}/salon`).set('X-Forwarded-For', `10.0.0.${i}, 203.0.113.9`);
      statuses.push(res.status);
    }
    expect(statuses).toEqual([200, 200, 429]);
  });

  // Phase 7, Review Focus 2: Cloudflare sits in front of Render, so the last entry is a proxy many visitors share
  it('OPS-IP-01: with two proxies, strangers behind the same proxy have their own limits', async () => {
    const clock = createFixedClock('2026-11-02T12:00:00Z');
    const publicLimiter = createMemoryLimiter({ limit: 2, windowMs: 60_000, clock });
    const router = Router();
    router.get('/salon', (req, res) => res.json({ ok: true }));
    const { app } = buildApp({ clock, env: { TRUST_PROXY_HOPS: '2' }, deps: { routers: { public: router }, limiters: { public: publicLimiter } } });
    const from = async (forwardedFor) => (await request(app).get(`${API}/salon`).set('X-Forwarded-For', forwardedFor)).status;

    expect([await from('203.0.113.1, 10.0.0.1'), await from('203.0.113.1, 10.0.0.1'), await from('203.0.113.1, 10.0.0.1')]).toEqual([200, 200, 429]);
    expect(await from('203.0.113.2, 10.0.0.1')).toBe(200);
    // a forged address in front changes nothing
    expect(await from('198.51.100.9, 203.0.113.1, 10.0.0.1')).toBe(429);
  });

  it('OPS-IP-03: the debug log says which entry is the visitor, never the address; the info log says nothing', async () => {
    const read = async (level) => {
      const logs = createLogCapture();
      const { app } = buildApp({ deps: { logger: createLogger({ level, destination: logs.stream }) } });
      await request(app).get(`${API}/health`).set('X-Forwarded-For', '203.0.113.1, 10.0.0.1').set('CF-Connecting-IP', '203.0.113.1');
      return logs;
    };
    const debug = await read('debug');
    expect(debug.entries().filter((e) => 'proxyHop' in e).map((e) => e.proxyHop)).toEqual([2]);
    expect(debug.text()).not.toMatch(/203\.0\.113\.1|10\.0\.0\.1/);
    expect((await read('info')).text()).not.toContain('proxyHop');
  });

  it('health checks do not share the public, /me or /admin limits', async () => {
    const clock = createFixedClock('2026-11-02T12:00:00Z');
    const tiny = createMemoryLimiter({ limit: 1, windowMs: 60_000, clock });
    const roomy = createMemoryLimiter({ limit: 100, windowMs: 60_000, clock });
    const { app } = buildApp({ clock, deps: { limiters: { health: roomy, public: tiny, me: tiny, admin: tiny } } });
    for (let i = 0; i < 3; i++) expect((await request(app).get(`${API}/health`)).status).toBe(200);
  });

  it.each(['health', 'ready'])('/%s has its own per-IP limit, so a bot spamming it gets 429', async (path) => {
    const clock = createFixedClock('2026-11-02T12:00:00Z');
    const health = createMemoryLimiter({ limit: 2, windowMs: 60_000, clock });
    const { app } = buildApp({ clock, deps: { limiters: { ...buildApp().deps.limiters, health } } });
    const statuses = [];
    for (let i = 0; i < 3; i++) statuses.push((await request(app).get(`${API}/${path}`)).status);
    expect(statuses).toEqual([200, 200, 429]);
    // A different address is unaffected
    expect((await request(app).get(`${API}/${path}`).set('X-Forwarded-For', '198.51.100.7')).status).toBe(200);
  });
});

describe('headers, CORS and errors', () => {
  it('SEC-03: a preflight from an unknown origin gets no Access-Control-Allow-Origin', async () => {
    const res = await request(buildApp().app)
      .options(`${API}/me`)
      .set('Origin', 'https://evil.example')
      .set('Access-Control-Request-Method', 'POST');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('a preflight from the frontend origin is allowed, with no credentials', async () => {
    const res = await request(buildApp().app)
      .options(`${API}/me`)
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'authorization,content-type,idempotency-key');
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(res.headers['access-control-allow-credentials']).toBeUndefined();
    expect(res.headers['access-control-allow-headers'].toLowerCase()).toContain('idempotency-key');
  });

  it('SEC-06: helmet security headers are present', async () => {
    const res = await request(buildApp().app).get(`${API}/health`);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBeDefined();
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('SEC-04: in production an unexpected error → 500 INTERNAL with no message or stack', async () => {
    const router = Router();
    router.get('/boom', () => {
      throw new Error('/srv/app secret');
    });
    const stubAuth = { kind: 'clerk', authenticate: async () => null };
    const { app } = buildApp({ env: productionEnv, deps: { auth: stubAuth, routers: { public: router } } });
    const res = await request(app).get(`${API}/boom`);
    expectEnvelope(res, 500, 'INTERNAL');
    expect(JSON.stringify(res.body)).not.toContain('secret');
    expect(JSON.stringify(res.body)).not.toContain('at ');
  });

  it('SEC-09: an unexpected driver error is logged by name and code, never by its text (an E11000 quotes the stored value)', async () => {
    const router = Router();
    router.get('/dup', () => {
      const message = 'E11000 duplicate key error collection: teion.clients index: email_1 dup key: { email: "jane@example.com" }';
      throw Object.assign(new Error(message), { name: 'MongoServerError', code: 11000, keyPattern: { email: 1 }, keyValue: { email: 'jane@example.com' } });
    });
    const { app, logs } = buildApp({ deps: { routers: { public: router } } });
    expectEnvelope(await request(app).get(`${API}/dup`), 500, 'INTERNAL');
    const logged = logs.entries().find((e) => e.msg === 'unhandled error');
    expect(logged.err).toMatchObject({ name: 'MongoServerError', code: 11000 });
    expect(logs.text()).not.toContain('jane@example.com');
  });

  it('SEC-10: a malformed %-escape in a path parameter → 400 VALIDATION_FAILED, not a logged 500', async () => {
    const router = Router();
    router.get('/things/:id', (req, res) => res.json({ id: req.params.id }));
    const { app, logs } = buildApp({ deps: { routers: { public: router } } });
    expectEnvelope(await request(app).get(`${API}/things/%E0%A4%A`), 400, 'VALIDATION_FAILED');
    expect(logs.text()).not.toContain('unhandled error');
  });

  it('SEC-10: a JSON body in a charset the parser refuses → 415 UNSUPPORTED_MEDIA_TYPE, not a logged 500', async () => {
    const { app, logs } = withProbes();
    const res = await request(app).post(`${API}/me/probe`).set('x-test-user', CUSTOMER).set('Content-Type', 'application/json; charset=latin1').send('{"a":1}');
    expectEnvelope(res, 415, 'UNSUPPORTED_MEDIA_TYPE');
    expect(logs.text()).not.toContain('unhandled error');
  });

  it('database outages surface as 503 SERVICE_UNAVAILABLE', async () => {
    const router = Router();
    router.get('/needs-db', () => {
      throw Object.assign(new Error('getaddrinfo ENOTFOUND cluster0.example'), { name: 'MongoServerSelectionError' });
    });
    const { app } = buildApp({ deps: { routers: { public: router } } });
    const res = await request(app).get(`${API}/needs-db`);
    expectEnvelope(res, 503, 'SERVICE_UNAVAILABLE');
    expect(JSON.stringify(res.body)).not.toContain('cluster0');
  });
});

describe('logging', () => {
  it('SEC-05: logs contain no token, phone or email', async () => {
    const { app, logs } = withProbes();
    await request(app)
      .post(`${API}/me/probe`)
      .set('x-test-user', CUSTOMER)
      .set('Authorization', 'Bearer eyJhbGciOiJSUzI1NiJ9.secret-token-body.sig')
      .set('Cookie', '__session=cookie-secret-value')
      .send({ phone: '868-555-0101', email: 'jane@example.com' });
    const text = logs.text();
    expect(text.length).toBeGreaterThan(0);
    expect(text).not.toContain('secret-token-body');
    expect(text).not.toContain('cookie-secret-value');
    expect(text).not.toContain('868-555-0101');
    expect(text).not.toContain('jane@example.com');
    expect(text).not.toContain(CUSTOMER);
  });

  it('request logs carry the request ID, status and a hashed actor', async () => {
    const { app, logs } = withProbes();
    const res = await request(app).get(`${API}/me/probe`).set('x-test-user', CUSTOMER);
    const entry = logs.entries().find((e) => e.req?.id === res.headers['x-request-id']);
    expect(entry).toBeDefined();
    expect(entry.res.statusCode).toBe(200);
    expect(entry.userHash).toMatch(/^[0-9a-f]{12}$/);
  });

  // A JSON line with the key twice reads differently in different log tools
  it('the request log line names the actor once: signed-in users are not also "anonymous"', async () => {
    const { app, logs } = withProbes();
    const res = await request(app).get(`${API}/me/probe`).set('x-test-user', CUSTOMER);
    const line = logs.text().split('\n').find((l) => l.includes(res.headers['x-request-id']) && l.includes('request completed'));
    expect(line.match(/"actor":/g)).toHaveLength(1);
    expect(JSON.parse(line).actor).toBe('user');
    const anonymous = await request(app).get(`${API}/health`);
    const anonymousLine = logs.text().split('\n').find((l) => l.includes(anonymous.headers['x-request-id']) && l.includes('request completed'));
    expect(JSON.parse(anonymousLine).actor).toBe('anonymous');
  });
});

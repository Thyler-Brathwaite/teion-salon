import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { Router } from 'express';
import { generateKeyPair, exportSPKI, SignJWT } from 'jose';
import { buildApp, OWNER, CUSTOMER } from '../support/buildApp.js';
import { createClerkAuth } from '../../src/lib/clerkAuth.js';
import { loadConfig } from '../../src/config/env.js';
import { validEnv } from '../support/env.js';

const API = '/api/v1';
const FRONTEND = validEnv.FRONTEND_ORIGIN;

let privateKey;
let otherPrivateKey;
let publicPem;
let app;

const nowSeconds = () => Math.floor(Date.now() / 1000);

function sign({ sub = CUSTOMER, azp = FRONTEND, iat, nbf, exp, key = privateKey, extra = {} } = {}) {
  const now = nowSeconds();
  const claims = { sid: 'sess_test', ...extra };
  if (azp !== null) claims.azp = azp; // null = omit the claim
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: 'ins_test', typ: 'JWT' })
    .setSubject(sub)
    .setIssuer('https://fake.clerk.accounts.dev')
    .setIssuedAt(iat ?? now - 5)
    .setNotBefore(nbf ?? now - 5)
    .setExpirationTime(exp ?? now + 60)
    .sign(key);
}

const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');

function probeRouter() {
  const router = Router();
  router.get('/probe', (req, res) => res.json({ userId: req.auth.userId }));
  return router;
}

beforeAll(async () => {
  const pair = await generateKeyPair('RS256', { extractable: true });
  privateKey = pair.privateKey;
  otherPrivateKey = (await generateKeyPair('RS256')).privateKey;
  // Networkless verification, as with CLERK_JWT_KEY in production
  publicPem = await exportSPKI(pair.publicKey);
  const auth = createClerkAuth({ secretKey: validEnv.CLERK_SECRET_KEY, jwtKey: publicPem, authorizedParties: [FRONTEND] });
  ({ app } = buildApp({ deps: { auth, routers: { me: probeRouter(), admin: probeRouter() } } }));
});

const get = (path, token) => {
  const req = request(app).get(`${API}${path}`);
  return token ? req.set('Authorization', `Bearer ${token}`) : req;
};

describe('Clerk token verification', () => {
  it('a valid Bearer token authenticates the user', async () => {
    const res = await get('/me/probe', await sign());
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ userId: CUSTOMER });
  });

  // Pasted into a one-line field, line breaks often arrive as a literal \n
  it('AUTH-14: the key as loadConfig stores it (pasted on one line with literal \\n) still verifies tokens', async () => {
    const config = loadConfig({ ...validEnv, CLERK_JWT_KEY: publicPem.replaceAll('\n', '\\n') });
    const auth = createClerkAuth({ secretKey: config.clerk.secretKey, jwtKey: config.clerk.jwtKey, authorizedParties: config.frontendOrigins });
    const { app: pasted } = buildApp({ deps: { auth, routers: { me: probeRouter() } } });
    const res = await request(pasted).get(`${API}/me/probe`).set('Authorization', `Bearer ${await sign()}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ userId: CUSTOMER });
  });

  it('AUTH-04: an expired token → 401', async () => {
    const now = nowSeconds();
    const token = await sign({ iat: now - 120, nbf: now - 120, exp: now - 60 });
    expect((await get('/me/probe', token)).status).toBe(401);
  });

  it('AUTH-04: a tampered signature → 401', async () => {
    const [header, payload, signature] = (await sign()).split('.');
    const middle = Math.floor(signature.length / 2);
    const flipped = signature[middle] === 'A' ? 'B' : 'A';
    const token = `${header}.${payload}.${signature.slice(0, middle)}${flipped}${signature.slice(middle + 1)}`;
    expect((await get('/me/probe', token)).status).toBe(401);
  });

  it('AUTH-04: a payload changed after signing → 401', async () => {
    const [header, , signature] = (await sign()).split('.');
    const now = nowSeconds();
    const forged = b64url({ sub: OWNER, azp: FRONTEND, iat: now, nbf: now, exp: now + 60 });
    expect((await get('/admin/probe', `${header}.${forged}.${signature}`)).status).toBe(401);
  });

  it('AUTH-04: a token signed by a different key → 401', async () => {
    expect((await get('/me/probe', await sign({ key: otherPrivateKey }))).status).toBe(401);
  });

  it('AUTH-04: nbf in the future → 401', async () => {
    const now = nowSeconds();
    expect((await get('/me/probe', await sign({ nbf: now + 120 }))).status).toBe(401);
  });

  it('AUTH-04: alg none → 401', async () => {
    const now = nowSeconds();
    const token = `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url({ sub: OWNER, azp: FRONTEND, iat: now, nbf: now, exp: now + 60 })}.`;
    expect((await get('/admin/probe', token)).status).toBe(401);
  });

  it('AUTH-05: azp from an origin not on the list → 401', async () => {
    expect((await get('/me/probe', await sign({ azp: 'https://evil.example' }))).status).toBe(401);
  });

  it('AUTH-05: a token with no azp → 401', async () => {
    expect((await get('/me/probe', await sign({ azp: null }))).status).toBe(401);
  });

  it('AUTH-04b: a valid token in the query string only → 401', async () => {
    const token = await sign();
    expect((await request(app).get(`${API}/me/probe?token=${token}`)).status).toBe(401);
  });

  it('AUTH-04b: a valid token in the __session cookie only → 401', async () => {
    const token = await sign();
    expect((await request(app).get(`${API}/me/probe`).set('Cookie', `__session=${token}`)).status).toBe(401);
  });

  it('a non-Bearer Authorization scheme → 401', async () => {
    const token = await sign();
    expect((await request(app).get(`${API}/me/probe`).set('Authorization', `Basic ${token}`)).status).toBe(401);
  });

  it('AUTH-07: the owner (in OWNER_CLERK_USER_IDS) passes /admin', async () => {
    const res = await get('/admin/probe', await sign({ sub: OWNER }));
    expect(res.status).toBe(200);
  });

  it('AUTH-07b: role metadata claiming owner is not trusted → 403', async () => {
    const token = await sign({ extra: { metadata: { role: 'owner' }, public_metadata: { role: 'owner' }, role: 'owner' } });
    const res = await get('/admin/probe', token);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });
});

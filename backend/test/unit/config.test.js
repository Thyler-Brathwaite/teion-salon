import { describe, it, expect } from 'vitest';
import { loadConfig } from '../../src/config/env.js';
import { productionEnv, TEST_JWT_KEY, validEnv } from '../support/env.js';

const without = (...keys) => {
  const env = { ...validEnv };
  for (const key of keys) delete env[key];
  return env;
};

const errorFrom = (fn) => {
  try {
    fn();
  } catch (err) {
    return err;
  }
  throw new Error('expected a throw');
};

describe('loadConfig', () => {
  it('parses a valid environment', () => {
    const config = loadConfig({ ...validEnv, FRONTEND_ORIGIN: 'http://localhost:5173,https://teion.example' });
    expect(config.nodeEnv).toBe('test');
    expect(config.port).toBe(3000);
    expect(config.ownerUserIds).toEqual(['user_owner1']);
    expect(config.frontendOrigins).toEqual(['http://localhost:5173', 'https://teion.example']);
    expect(config.salonTimezone).toBe('America/Port_of_Spain');
    expect(config.upstash).toEqual({ url: validEnv.UPSTASH_REDIS_REST_URL, token: validEnv.UPSTASH_REDIS_REST_TOKEN });
  });

  it('SEC-08: missing CLERK_SECRET_KEY names the variable but prints no values', () => {
    const error = errorFrom(() => loadConfig(without('CLERK_SECRET_KEY')));
    expect(error.message).toContain('CLERK_SECRET_KEY');
    for (const value of Object.values(validEnv)) {
      if (value.length > 6) expect(error.message).not.toContain(value);
    }
  });

  it('SEC-08: a malformed secret is reported by name without echoing it', () => {
    const error = errorFrom(() => loadConfig({ ...validEnv, CLERK_SECRET_KEY: 'pk_test_wrongKindOfKey' }));
    expect(error.message).toContain('CLERK_SECRET_KEY');
    expect(error.message).not.toContain('wrongKindOfKey');
  });

  it('AUTH-12: refuses to start in production with no owner IDs', () => {
    expect(() => loadConfig({ ...validEnv, NODE_ENV: 'production', OWNER_CLERK_USER_IDS: '' })).toThrow(/OWNER_CLERK_USER_IDS/);
  });

  it('allows an empty owner list outside production', () => {
    expect(loadConfig({ ...validEnv, OWNER_CLERK_USER_IDS: '' }).ownerUserIds).toEqual([]);
  });

  it('rejects owner IDs that are not Clerk user IDs', () => {
    expect(() => loadConfig({ ...validEnv, OWNER_CLERK_USER_IDS: 'Teion' })).toThrow(/OWNER_CLERK_USER_IDS/);
    expect(() => loadConfig({ ...validEnv, OWNER_CLERK_USER_IDS: 'user_a, user_b' })).toThrow(/OWNER_CLERK_USER_IDS/);
  });

  it('accepts several comma-separated owner IDs', () => {
    expect(loadConfig({ ...validEnv, OWNER_CLERK_USER_IDS: 'user_a,user_b' }).ownerUserIds).toEqual(['user_a', 'user_b']);
  });

  it('requires both Upstash variables or neither', () => {
    expect(() => loadConfig(without('UPSTASH_REDIS_REST_TOKEN'))).toThrow(/UPSTASH_REDIS_REST_TOKEN/);
    expect(loadConfig(without('UPSTASH_REDIS_REST_TOKEN', 'UPSTASH_REDIS_REST_URL')).upstash).toBeNull();
  });

  it('requires Upstash in production', () => {
    const env = { ...without('UPSTASH_REDIS_REST_TOKEN', 'UPSTASH_REDIS_REST_URL'), NODE_ENV: 'production' };
    expect(() => loadConfig(env)).toThrow(/UPSTASH_REDIS_REST_URL/);
  });

  describe('Resend', () => {
    const resend = { RESEND_API_KEY: 're_fakeKey123', EMAIL_FROM: "Teion's Hair Salon <onboarding@resend.dev>" };

    it('exposes both variables as config.resend', () => {
      expect(loadConfig({ ...validEnv, ...resend }).resend).toEqual({ apiKey: resend.RESEND_API_KEY, from: resend.EMAIL_FROM, replyTo: null });
    });

    it('is null when neither is set', () => {
      expect(loadConfig(validEnv).resend).toBeNull();
    });

    it('requires both variables or neither, naming the missing one', () => {
      expect(() => loadConfig({ ...validEnv, RESEND_API_KEY: resend.RESEND_API_KEY })).toThrow(/EMAIL_FROM must be set together/);
      expect(() => loadConfig({ ...validEnv, EMAIL_FROM: resend.EMAIL_FROM })).toThrow(/RESEND_API_KEY must be set together/);
    });

    it('requires both in production', () => {
      expect(() => loadConfig({ ...validEnv, NODE_ENV: 'production' })).toThrow(/RESEND_API_KEY is required in production/);
      expect(loadConfig({ ...validEnv, ...resend, NODE_ENV: 'production', CLERK_JWT_KEY: TEST_JWT_KEY }).resend).not.toBeNull();
    });

    it('rejects a malformed key or sender without echoing them', () => {
      const error = errorFrom(() => loadConfig({ ...validEnv, ...resend, RESEND_API_KEY: 'abc' }));
      expect(error.message).toContain('RESEND_API_KEY');
      expect(error.message).not.toContain('abc');
      expect(() => loadConfig({ ...validEnv, ...resend, EMAIL_FROM: 'nobody' })).toThrow(/EMAIL_FROM/);
    });
  });

  it('rejects an unknown timezone', () => {
    expect(() => loadConfig({ ...validEnv, SALON_TIMEZONE: 'Mars/Olympus' })).toThrow(/SALON_TIMEZONE/);
  });

  it('rejects a frontend origin with a path or trailing slash', () => {
    expect(() => loadConfig({ ...validEnv, FRONTEND_ORIGIN: 'http://localhost:5173/' })).toThrow(/FRONTEND_ORIGIN/);
  });

  it('rejects a MongoDB URI that is not a mongodb:// or mongodb+srv:// URL', () => {
    expect(() => loadConfig({ ...validEnv, MONGODB_URI: 'PASTE_MONGODB_CONNECTION_STRING_HERE' })).toThrow(/MONGODB_URI/);
  });
});

// Without the key, every forged token with an unknown key id makes the API
// fetch Clerk's key set, unthrottled, before any rate limit runs.
describe('AUTH-14: networkless token verification (CLERK_JWT_KEY)', () => {
  const { CLERK_JWT_KEY, ...productionWithoutKey } = { ...validEnv, ...productionEnv };

  it('is required in production', () => {
    expect(CLERK_JWT_KEY).toBe(TEST_JWT_KEY);
    expect(() => loadConfig(productionWithoutKey)).toThrow(/CLERK_JWT_KEY is required in production/);
    expect(loadConfig({ ...validEnv, ...productionEnv }).clerk.jwtKey).toBe(TEST_JWT_KEY);
  });

  it('is optional outside production', () => {
    expect(loadConfig(validEnv).clerk.jwtKey).toBeNull();
  });

  it('accepts the PEM however it was pasted (CRLF, one line, spaces, literal \\n) and stores the standard form', () => {
    const pastes = [
      TEST_JWT_KEY.replaceAll('\n', '\r\n'),
      TEST_JWT_KEY.replaceAll('\n', ''),
      TEST_JWT_KEY.replaceAll('\n', ' '),
      TEST_JWT_KEY.replaceAll('\n', '\\n'),
      `  ${TEST_JWT_KEY}\n`,
    ];
    for (const pasted of pastes) {
      expect(loadConfig({ ...validEnv, CLERK_JWT_KEY: pasted }).clerk.jwtKey, pasted).toBe(TEST_JWT_KEY);
    }
  });

  it('refuses a value that is not an RSA public key, naming the variable without echoing it', () => {
    const notBase64 = '-----BEGIN PUBLIC KEY-----\nnot*base64*at*all\n-----END PUBLIC KEY-----';
    const truncated = TEST_JWT_KEY.replace('fwIDAQAB', '');
    for (const bad of ['sk_test_fakeSecretValue123', notBase64, truncated]) {
      const error = errorFrom(() => loadConfig({ ...validEnv, CLERK_JWT_KEY: bad }));
      expect(error.message).toContain('CLERK_JWT_KEY');
      expect(error.message).not.toContain('fakeSecretValue123');
      expect(error.message).not.toContain('base64*at');
      expect(error.message).not.toContain('MIIBIjAN');
    }
  });
});

describe('webhook signing secret', () => {
  it('is optional and defaults to null', () => {
    expect(loadConfig(without('CLERK_WEBHOOK_SIGNING_SECRET')).clerk.webhookSecret).toBeNull();
    expect(loadConfig(validEnv).clerk.webhookSecret).toBe(validEnv.CLERK_WEBHOOK_SIGNING_SECRET);
  });

  it('SEC-08: a malformed secret is reported by name without echoing it', () => {
    const error = errorFrom(() => loadConfig({ ...validEnv, CLERK_WEBHOOK_SIGNING_SECRET: 'not-a-secret-value' }));
    expect(error.message).toContain('CLERK_WEBHOOK_SIGNING_SECRET');
    expect(error.message).not.toContain('not-a-secret-value');
  });

  describe('EML-08: EMAIL_REPLY_TO', () => {
    const resend = { RESEND_API_KEY: 're_fakeKey123', EMAIL_FROM: 'Salon <s@example.com>' };
    it('is where replies go', () => {
      expect(loadConfig({ ...validEnv, ...resend, EMAIL_REPLY_TO: 'teion@example.com' }).resend.replyTo).toBe('teion@example.com');
    });
    it('a bad address is reported by name without echoing it', () => {
      const error = errorFrom(() => loadConfig({ ...validEnv, ...resend, EMAIL_REPLY_TO: 'not-an-email' }));
      expect(error.message).toContain('EMAIL_REPLY_TO');
      expect(error.message).not.toContain('not-an-email');
    });
  });

  describe('OPS-IP-04: TRUST_PROXY_HOPS', () => {
    it('is 1 when unset, and the number when set', () => {
      expect(loadConfig(validEnv).trustProxyHops).toBe(1);
      expect(loadConfig({ ...validEnv, TRUST_PROXY_HOPS: '3' }).trustProxyHops).toBe(3);
    });
    it.each(['0', '6', '1.5', 'true', ''])('refuses %j, naming the variable', (value) => {
      expect(errorFrom(() => loadConfig({ ...validEnv, TRUST_PROXY_HOPS: value })).message).toContain('TRUST_PROXY_HOPS');
    });
  });

  describe('EML-06: EMAIL_ASSET_BASE_URL', () => {
    it('drops a trailing slash', () => {
      expect(loadConfig({ ...validEnv, EMAIL_ASSET_BASE_URL: 'https://teion-salon.onrender.com/' }).email.assetBaseUrl).toBe('https://teion-salon.onrender.com');
    });
    it('is null when unset', () => {
      expect(loadConfig(without('EMAIL_ASSET_BASE_URL')).email.assetBaseUrl).toBeNull();
    });
    it.each(['not a url', 'ftp://x.test'])('refuses %s, naming the variable', (value) => {
      expect(errorFrom(() => loadConfig({ ...validEnv, EMAIL_ASSET_BASE_URL: value })).message).toContain('EMAIL_ASSET_BASE_URL');
    });
  });
});

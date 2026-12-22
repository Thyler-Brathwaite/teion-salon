import { createPublicKey } from 'node:crypto';
import { z } from 'zod';

const isTimezone = (value) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

const isOrigin = (value) => {
  try {
    return new URL(value).origin === value;
  } catch {
    return false;
  }
};

const optional = z.string().trim().min(1).optional();

// Clerk's PEM public key (Dashboard → API keys), however it was pasted: line
// breaks, one line, spaces or a literal \n. Stored as a standard PEM; anything
// that isn't an RSA public key is refused here, not at the first sign-in.
const ClerkJwtKey = z.string().transform((value, ctx) => {
  const body = /^-----BEGINPUBLICKEY-----([A-Za-z0-9+/]+={0,2})-----ENDPUBLICKEY-----$/.exec(value.replace(/\\n|\s/g, ''))?.[1];
  const pem = body && `-----BEGIN PUBLIC KEY-----\n${body.match(/.{1,64}/g).join('\n')}\n-----END PUBLIC KEY-----`;
  try {
    if (pem && createPublicKey(pem).asymmetricKeyType === 'rsa') return pem;
  } catch {
    // not a key: reported below
  }
  ctx.addIssue({ code: 'custom', message: 'must be the PEM public key from Clerk (Dashboard → API keys)' });
  return z.NEVER;
});

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    MONGODB_URI: z.string().regex(/^mongodb(\+srv)?:\/\/\S+$/, 'must be a mongodb:// or mongodb+srv:// URL'),
    CLERK_SECRET_KEY: z.string().regex(/^sk_(test|live)_\S+$/, 'must start with sk_test_ or sk_live_'),
    // PEM public key: verifies session tokens without a network call. Required in
    // production: without it a forged token with an unknown key id makes the API
    // fetch Clerk's key set on every request, before any rate limit runs.
    CLERK_JWT_KEY: ClerkJwtKey.optional(),
    // Optional: without it the Clerk webhook endpoint answers 503
    CLERK_WEBHOOK_SIGNING_SECRET: z.string().regex(/^whsec_\S+$/, 'must start with whsec_').optional(),
    OWNER_CLERK_USER_IDS: z
      .string()
      .default('')
      .refine((v) => v === '' || /^user_[A-Za-z0-9]+(,user_[A-Za-z0-9]+)*$/.test(v), 'must be Clerk user IDs (user_...) separated by commas, no spaces'),
    UPSTASH_REDIS_REST_URL: z.string().regex(/^https:\/\/\S+$/, 'must be an https:// URL').optional(),
    UPSTASH_REDIS_REST_TOKEN: optional,
    // Resend (email): set together; required in production
    RESEND_API_KEY: z.string().regex(/^re_\S+$/, 'must start with re_').optional(),
    EMAIL_FROM: z.string().trim().min(1).refine((v) => v.includes('@'), 'must be an email address, optionally with a display name').optional(),
    // Optional: where a client's reply to an email goes (clients see this address)
    EMAIL_REPLY_TO: z.email('must be an email address').optional(),
    // Proxies between the visitor and this API; see lib/proxyHops.js for how to read the right number
    TRUST_PROXY_HOPS: z.coerce.number().int().min(1).max(5).default(1),
    SALON_TIMEZONE: z.string().refine(isTimezone, 'must be an IANA timezone such as America/Port_of_Spain'),
    // Optional: where the emails load the salon's logo from (this API's public address);
    // unset, the emails show the salon's name in gold text instead
    EMAIL_ASSET_BASE_URL: z
      .string()
      .trim()
      .refine((v) => /^https?:\/\/\S+$/.test(v) && URL.canParse(v), 'must be an http:// or https:// URL')
      .optional(),
    // Optional: where owner notification emails go (booking created/cancelled/rescheduled)
    OWNER_NOTIFY_EMAIL: z.email('must be an email address').optional(),
    FRONTEND_ORIGIN: z
      .string()
      .refine((v) => v.split(',').every(isOrigin), 'must be comma-separated origins like https://example.com (no path or trailing slash)'),
  })
  .superRefine((env, ctx) => {
    const production = env.NODE_ENV === 'production';
    if (production && env.OWNER_CLERK_USER_IDS === '') {
      ctx.addIssue({ code: 'custom', path: ['OWNER_CLERK_USER_IDS'], message: 'is required in production' });
    }
    if (production && env.CLERK_JWT_KEY === undefined) {
      ctx.addIssue({ code: 'custom', path: ['CLERK_JWT_KEY'], message: 'is required in production' });
    }
    const hasUrl = Boolean(env.UPSTASH_REDIS_REST_URL);
    const hasToken = Boolean(env.UPSTASH_REDIS_REST_TOKEN);
    if (hasUrl !== hasToken) {
      const missing = hasUrl ? 'UPSTASH_REDIS_REST_TOKEN' : 'UPSTASH_REDIS_REST_URL';
      ctx.addIssue({ code: 'custom', path: [missing], message: 'must be set together with the other Upstash variable' });
    } else if (production && !hasUrl) {
      ctx.addIssue({ code: 'custom', path: ['UPSTASH_REDIS_REST_URL'], message: 'is required in production' });
    }
    const hasKey = Boolean(env.RESEND_API_KEY);
    const hasFrom = Boolean(env.EMAIL_FROM);
    if (hasKey !== hasFrom) {
      const missing = hasKey ? 'EMAIL_FROM' : 'RESEND_API_KEY';
      ctx.addIssue({ code: 'custom', path: [missing], message: 'must be set together with the other Resend variable' });
    } else if (production && !hasKey) {
      ctx.addIssue({ code: 'custom', path: ['RESEND_API_KEY'], message: 'is required in production' });
    }
  });

export class ConfigError extends Error {
  name = 'ConfigError';
}

// Validates the environment. Errors name the variables but never print their values.
export function loadConfig(env = process.env) {
  const result = schema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => {
      const name = issue.path.join('.');
      const message = issue.code === 'invalid_type' ? 'is required' : issue.message;
      return `${name} ${message}`;
    });
    throw new ConfigError(`Invalid configuration: ${problems.join('; ')}`);
  }
  const e = result.data;
  return {
    nodeEnv: e.NODE_ENV,
    port: e.PORT,
    logLevel: e.LOG_LEVEL,
    mongodbUri: e.MONGODB_URI,
    clerk: { secretKey: e.CLERK_SECRET_KEY, jwtKey: e.CLERK_JWT_KEY ?? null, webhookSecret: e.CLERK_WEBHOOK_SIGNING_SECRET ?? null },
    ownerUserIds: e.OWNER_CLERK_USER_IDS === '' ? [] : e.OWNER_CLERK_USER_IDS.split(','),
    upstash: e.UPSTASH_REDIS_REST_URL ? { url: e.UPSTASH_REDIS_REST_URL, token: e.UPSTASH_REDIS_REST_TOKEN } : null,
    resend: e.RESEND_API_KEY ? { apiKey: e.RESEND_API_KEY, from: e.EMAIL_FROM, replyTo: e.EMAIL_REPLY_TO ?? null } : null,
    trustProxyHops: e.TRUST_PROXY_HOPS,
    salonTimezone: e.SALON_TIMEZONE,
    ownerNotifyEmail: e.OWNER_NOTIFY_EMAIL ?? null,
    email: { assetBaseUrl: e.EMAIL_ASSET_BASE_URL ? e.EMAIL_ASSET_BASE_URL.replace(/\/+$/, '') : null },
    frontendOrigins: e.FRONTEND_ORIGIN.split(','),
  };
}

// A complete, valid environment using obviously fake values.
export const validEnv = {
  NODE_ENV: 'test',
  PORT: '3000',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/teion-test',
  CLERK_SECRET_KEY: 'sk_test_fakeSecretValue123',
  OWNER_CLERK_USER_IDS: 'user_owner1',
  UPSTASH_REDIS_REST_URL: 'https://fake-db.upstash.io',
  UPSTASH_REDIS_REST_TOKEN: 'fakeUpstashToken1234567890',
  SALON_TIMEZONE: 'America/Port_of_Spain',
  FRONTEND_ORIGIN: 'http://localhost:5173',
  OWNER_NOTIFY_EMAIL: 'owner@example.com',
  CLERK_WEBHOOK_SIGNING_SECRET: 'whsec_' + Buffer.alloc(32, 7).toString('base64'),
};

// A throwaway RSA public key (no private half kept), in the PEM form Clerk shows
export const TEST_JWT_KEY = `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAo5nwNcfv0vHi4lTkGuKf
pquwWT1+MOPFlcgBlJ9g729P8Uqgi3c5oiN80lw36RvbwhsCEzEuSH7ebKs5WjFH
HxWUroBWw+35s1wigvh8Mnlhh5HMfVf+WSpDwYwRPjQ79H8Nme638bH8jR9FoCFZ
MslLkA9m2YMuwF1GjwrPFGtccrEwZj7oPEFX3Dwx0KSKBXtby/YI6ZWNdhzG2In9
SZW+Yc324FWihnDz86vTdQ18mNYr94o73Y1RnL4a9YXXV5mTOi/iOLwWL95ca+fJ
ep3ekpccX5iWWEPrf3oZeJvq1rAljj5naUs6+qPU/7MWm2VEZCKZu0hZrJFwXRDC
fwIDAQAB
-----END PUBLIC KEY-----`;

// What production adds on top of validEnv: Resend and networkless token verification
export const productionEnv = {
  NODE_ENV: 'production',
  RESEND_API_KEY: 're_fakeKey123',
  EMAIL_FROM: 'Salon <s@example.com>',
  CLERK_JWT_KEY: TEST_JWT_KEY,
};

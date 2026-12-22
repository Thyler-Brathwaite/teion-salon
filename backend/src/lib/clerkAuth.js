import { verifyToken } from '@clerk/backend';

const BEARER = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*)$/;

// Verifies Clerk session tokens from the Authorization header only: no cookies,
// no query string (07 §5.1). Returns { userId } or null; never throws.
export function createClerkAuth({ secretKey, jwtKey, authorizedParties, logger }) {
  return {
    kind: 'clerk',
    async authenticate(req) {
      const match = BEARER.exec(req.get('authorization') ?? '');
      if (!match) return null;
      try {
        const payload = await verifyToken(match[1], { secretKey, jwtKey: jwtKey ?? undefined, authorizedParties });
        return typeof payload.sub === 'string' && payload.sub ? { userId: payload.sub } : null;
      } catch (err) {
        logger?.debug({ reason: err.reason ?? err.name }, 'session token rejected');
        return null;
      }
    },
  };
}

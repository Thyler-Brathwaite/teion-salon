import { forbidden, unauthenticated } from '../lib/errors.js';

export function requireUser(auth) {
  return async (req, res, next) => {
    req.auth = await auth.authenticate(req);
    if (!req.auth) throw unauthenticated();
    next();
  };
}

// Owner = Clerk user ID in OWNER_CLERK_USER_IDS. Token metadata is never trusted (AUTH-07b).
export function requireOwner(ownerUserIds) {
  const owners = new Set(ownerUserIds);
  return (req, res, next) => {
    if (!owners.has(req.auth.userId)) throw forbidden();
    next();
  };
}

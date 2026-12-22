import { isIPv6 } from 'node:net';
import { AppError } from '../lib/errors.js';

// One visitor, one key. An IPv6 connection owns a whole /64 (billions of addresses), so the first four groups
// count; an IPv4 address written as IPv6 counts as itself.
function visitorOf(ip) {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip ?? '');
  if (mapped) return mapped[1];
  if (!isIPv6(ip ?? '')) return ip;
  const [head, tail] = ip.split('::');
  const groups = head ? head.split(':') : [];
  if (tail !== undefined) {
    const last = tail ? tail.split(':') : [];
    while (groups.length + last.length < 8) groups.push('0');
    groups.push(...last);
  }
  return `${groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(':')}::/64`;
}

export const byIp = (req) => `ip:${visitorOf(req.ip)}`;
export const byUser = (req) => `user:${req.auth.userId}`;

export function rateLimit({ limiter, key, clock }) {
  return async (req, res, next) => {
    const result = await limiter.limit(key(req));
    if (result.success) return next();
    const seconds = Math.max(1, Math.ceil((result.resetAt.getTime() - clock.now().getTime()) / 1000));
    res.set('Retry-After', String(seconds));
    throw new AppError(429, 'RATE_LIMITED', 'Too many attempts. Please try again shortly.');
  };
}

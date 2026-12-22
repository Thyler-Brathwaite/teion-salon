import { randomUUID } from 'node:crypto';
import { domainError } from '../domain/domainErrors.js';

const LEASE_MS = 30_000;
const KEEP_MS = 24 * 3_600_000;

// 04 §5 with the CH-1 change: completion happens inside the business
// transaction and is fenced by the lease token, so an attempt whose lease was
// taken over can never overwrite the winner's stored response.
export function createIdempotencyRepo(models) {
  const { IdempotencyKey } = models;

  async function begin({ scope, key, requestHash, now }, retried = false) {
    const leaseToken = randomUUID();
    const leaseUntil = new Date(now.getTime() + LEASE_MS);
    try {
      await IdempotencyKey.create({
        scope,
        key,
        requestHash,
        state: 'in_progress',
        leaseToken,
        leaseUntil,
        expiresAt: new Date(now.getTime() + KEEP_MS),
      });
      return { outcome: 'new', leaseToken };
    } catch (err) {
      if (err.code !== 11000) throw err;
    }

    const record = await IdempotencyKey.findOne({ scope, key }).lean();
    // Gone (TTL) or past expiry but not yet removed: start again, once
    if (!record || record.expiresAt <= now) {
      if (retried) return { outcome: 'in_progress' };
      if (record) await IdempotencyKey.deleteOne({ _id: record._id, expiresAt: record.expiresAt });
      return begin({ scope, key, requestHash, now }, true);
    }
    if (record.requestHash !== requestHash) return { outcome: 'reused' };
    if (record.state === 'completed') return { outcome: 'replay', record };
    if (record.leaseUntil > now) return { outcome: 'in_progress' };

    // The lease expired without completing: take it over with a new token
    const takeover = await IdempotencyKey.updateOne(
      { _id: record._id, state: 'in_progress', leaseToken: record.leaseToken },
      { leaseToken, leaseUntil },
    );
    return takeover.modifiedCount === 1 ? { outcome: 'new', leaseToken } : { outcome: 'in_progress' };
  }

  async function complete({ scope, key, leaseToken, status, body }, session) {
    const result = await IdempotencyKey.updateOne(
      { scope, key, leaseToken, state: 'in_progress' },
      { state: 'completed', responseStatus: status, responseBody: body },
      { session },
    );
    if (result.matchedCount === 0) throw domainError('REQUEST_IN_PROGRESS');
  }

  // After a 5xx, so a retry with the same key runs fresh
  async function release({ scope, key, leaseToken }) {
    await IdempotencyKey.deleteOne({ scope, key, leaseToken, state: 'in_progress' });
  }

  return { begin, complete, release };
}

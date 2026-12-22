import { domainError } from '../domain/domainErrors.js';

// Every booking write runs here (03 §4, 07 §3.5). The driver's own
// withTransaction can retry for 120 s; this is bounded instead (CH-3), so a
// request stays well inside the 30 s idempotency lease.
const TXN_OPTIONS = {
  readConcern: { level: 'snapshot' },
  writeConcern: { w: 'majority' },
  readPreference: 'primary',
};

const hasLabel = (err, label) => Boolean(err?.hasErrorLabel?.(label) || err?.errorLabels?.includes?.(label));
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Waits before re-running after a write conflict: ~50–150 ms, then ~200–500 ms.
// The conflicting transaction must have time to commit, or the retry just
// conflicts again; on a slow host (CI, Atlas over the network) a booking
// transaction can take a few hundred ms. Jitter spreads simultaneous losers.
const conflictBackoff = (attempt) => {
  const [min, max] = attempt === 1 ? [50, 150] : [200, 500];
  return min + Math.random() * (max - min);
};

async function abort(session) {
  if (session.inTransaction()) await session.abortTransaction().catch(() => {});
}

// After a commit attempt the driver can no longer abort, but if the outcome was
// unknown the transaction may still be open on the server, holding its claim
// locks until its lifetime limit (60 s). Killing our own session ends it. Best
// effort: if the server refuses, the lifetime limit still applies.
async function endOnServer(connection, session) {
  await connection.db
    .admin()
    .command({ killSessions: [session.id] })
    .catch(() => {});
}

// Elapsed time uses the monotonic timer: this is a request budget, not business time.
export async function withBookingTxn(connection, work, { maxAttempts = 3, maxMs = 5_000 } = {}) {
  const deadline = performance.now() + maxMs;
  const timeLeft = () => performance.now() < deadline;
  const session = await connection.startSession();
  try {
    for (let attempt = 1; ; attempt += 1) {
      session.startTransaction(TXN_OPTIONS);
      let result;
      try {
        result = await work(session);
      } catch (err) {
        await abort(session);
        if (!hasLabel(err, 'TransientTransactionError')) throw err;
        if (attempt >= maxAttempts || !timeLeft()) throw domainError('BOOKING_BUSY_RETRY');
        await pause(conflictBackoff(attempt));
        continue;
      }

      // The work succeeded; only the commit is retried when its outcome is unknown.
      for (;;) {
        try {
          await session.commitTransaction();
          return result;
        } catch (err) {
          if (hasLabel(err, 'UnknownTransactionCommitResult') && timeLeft()) {
            await pause(10 + Math.random() * 40);
            continue;
          }
          if (hasLabel(err, 'TransientTransactionError') && attempt < maxAttempts && timeLeft()) break;
          await abort(session);
          await endOnServer(connection, session);
          // The outcome may be unknown here; a retry with the same idempotency key resolves it
          if (hasLabel(err, 'UnknownTransactionCommitResult') || hasLabel(err, 'TransientTransactionError')) {
            throw domainError('BOOKING_BUSY_RETRY');
          }
          throw err;
        }
      }
      // A transient error on commit: re-run the work after the same wait as above
      await abort(session);
      await pause(conflictBackoff(attempt));
    }
  } finally {
    await session.endSession();
  }
}

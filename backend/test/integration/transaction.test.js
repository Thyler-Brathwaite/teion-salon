import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import mongoose from 'mongoose';
import { withBookingTxn } from '../../src/repositories/transaction.js';
import { startDb } from '../support/db.js';

let ctx;
beforeAll(async () => {
  ctx = await startDb();
});
afterAll(async () => {
  await ctx?.stop();
});
beforeEach(async () => {
  await ctx.reset();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await failPoint('off');
  // A transaction whose commit outcome was unknown can stay open on the server
  // (holding its claim locks) until its lifetime limit; end it so one test's
  // failure can't spill into the next.
  await ctx.connection.db.admin().command({ killAllSessions: [] });
});

const failPoint = (mode, data = {}) =>
  ctx.connection.db.admin().command({ configureFailPoint: 'failCommand', mode, ...(mode === 'off' ? {} : { data }) });

const claim = (minute = 0) => ({
  resourceId: 'teion',
  slotStart: new Date(Date.UTC(2026, 10, 4, 14, minute)),
  holderType: 'appointment',
  holderId: new mongoose.Types.ObjectId(),
});

// The work a booking does: one write inside the session. Counts how often it ran.
function countingWork() {
  const work = async (session) => {
    work.runs += 1;
    await ctx.models.SlotClaim.create([claim()], { session });
    return 'committed';
  };
  work.runs = 0;
  return work;
}

describe('withBookingTxn', () => {
  it('commits the work and returns its result', async () => {
    const work = countingWork();
    await expect(withBookingTxn(ctx.connection, work)).resolves.toBe('committed');
    expect(work.runs).toBe(1);
    expect(await ctx.models.SlotClaim.countDocuments()).toBe(1);
  });

  // A slower host (CI, Atlas over the network) keeps the winner's transaction
  // open for longer; the loser's bounded retry must outlast it and then
  // succeed, not give up with 503 (NCW-05c failed this way in CI). Jitter is
  // pinned to its minimum (50 + 200 ms of waiting) so the test is
  // deterministic: the 200 ms hold always ends before the last attempt.
  it('a write conflict with a transaction held open for 200 ms is retried until it commits, not 503', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const [doc] = await ctx.models.SlotClaim.create([claim(0)]);
    const holder = await ctx.connection.startSession();
    holder.startTransaction({ readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
    await ctx.models.SlotClaim.updateOne({ _id: doc._id }, { expiresAt: new Date(0) }, { session: holder });
    const released = new Promise((resolve) => setTimeout(resolve, 200)).then(() => holder.commitTransaction()).finally(() => holder.endSession());

    const work = async (session) => {
      await ctx.models.SlotClaim.updateOne({ _id: doc._id }, { expiresAt: new Date(1) }, { session });
      return 'committed';
    };
    await expect(withBookingTxn(ctx.connection, work)).resolves.toBe('committed');
    await released;
    expect((await ctx.models.SlotClaim.findById(doc._id).lean()).expiresAt).toEqual(new Date(1));
  });

  it('F-DB-03 a transient error on the claim insert re-runs the work once; one claim stored', async () => {
    await failPoint({ times: 1 }, { failCommands: ['insert'], errorCode: 112, errorLabels: ['TransientTransactionError'] });
    const work = countingWork();
    await expect(withBookingTxn(ctx.connection, work)).resolves.toBe('committed');
    expect(work.runs).toBe(2);
    expect(await ctx.models.SlotClaim.countDocuments()).toBe(1);
  });

  // A conflict reported at commit gets the same wait as one reported by the
  // work; re-running at once would just meet the same conflict again.
  it('a transient error on commit re-runs the work after the conflict backoff, not at once', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    await failPoint({ times: 1 }, { failCommands: ['commitTransaction'], errorCode: 112, errorLabels: ['TransientTransactionError'] });
    const startedAt = [];
    const work = async (session) => {
      startedAt.push(performance.now());
      await ctx.models.SlotClaim.create([claim()], { session });
      return 'committed';
    };
    await expect(withBookingTxn(ctx.connection, work)).resolves.toBe('committed');
    expect(startedAt).toHaveLength(2);
    expect(startedAt[1] - startedAt[0]).toBeGreaterThanOrEqual(45);
    expect(await ctx.models.SlotClaim.countDocuments()).toBe(1);
  });

  it('F-DB-03b an unknown commit result retries the commit, not the work; no duplicate', async () => {
    // MaxTimeMSExpired with the label set explicitly: the driver doesn't retry it
    // itself, so withBookingTxn's commit retry is what recovers. (An earlier
    // version used code 91, ShutdownInProgress, which also makes the driver reset
    // its connection pool; under a loaded parallel run that occasionally broke
    // the following tests.)
    await failPoint({ times: 1 }, { failCommands: ['commitTransaction'], errorCode: 50, errorLabels: ['UnknownTransactionCommitResult'] });
    const work = countingWork();
    await expect(withBookingTxn(ctx.connection, work)).resolves.toBe('committed');
    expect(work.runs).toBe(1);
    expect(await ctx.models.SlotClaim.countDocuments()).toBe(1);
  });

  it('F-DB-03c transient errors every time → 503 BOOKING_BUSY_RETRY after 3 attempts and within 5 s; nothing stored', async () => {
    await failPoint('alwaysOn', { failCommands: ['insert'], errorCode: 112, errorLabels: ['TransientTransactionError'] });
    const work = countingWork();
    const started = performance.now();
    await expect(withBookingTxn(ctx.connection, work)).rejects.toMatchObject({ code: 'BOOKING_BUSY_RETRY', status: 503 });
    expect(performance.now() - started).toBeLessThan(5_500);
    expect(work.runs).toBe(3);
    await failPoint('off');
    expect(await ctx.models.SlotClaim.countDocuments()).toBe(0);
  });

  it('giving up on an unknown commit outcome ends the server-side transaction, so the slot is not left locked', async () => {
    await failPoint('alwaysOn', { failCommands: ['commitTransaction'], errorCode: 50, errorLabels: ['UnknownTransactionCommitResult'] });
    await expect(withBookingTxn(ctx.connection, countingWork(), { maxMs: 500 })).rejects.toMatchObject({ code: 'BOOKING_BUSY_RETRY' });
    await failPoint('off');

    // The abandoned transaction never committed. Without ending it, it would hold
    // its uncommitted claim for up to 60 s and this insert would write-conflict.
    // The driver pools sessions and would hand the same one to the next
    // transaction (which silently ends the old one), so hold it aside: in
    // production the next booking comes from another request and session.
    const held = ctx.connection.getClient().startSession();
    try {
      const work = countingWork();
      const started = performance.now();
      await expect(withBookingTxn(ctx.connection, work)).resolves.toBe('committed');
      expect(work.runs).toBe(1);
      expect(performance.now() - started).toBeLessThan(1_000);
    } finally {
      await held.endSession();
    }
  });

  it('a duplicate claim is not retried: the error reaches the caller after one run', async () => {
    await ctx.models.SlotClaim.create(claim());
    const work = countingWork();
    await expect(withBookingTxn(ctx.connection, work)).rejects.toMatchObject({ code: 11000 });
    expect(work.runs).toBe(1);
    expect(await ctx.models.SlotClaim.countDocuments()).toBe(1);
  });

  it('an error thrown by the work aborts everything it wrote', async () => {
    const work = async (session) => {
      await ctx.models.SlotClaim.create([claim(0), claim(15)], { session, ordered: true });
      throw new Error('rule failed');
    };
    await expect(withBookingTxn(ctx.connection, work)).rejects.toThrow('rule failed');
    expect(await ctx.models.SlotClaim.countDocuments()).toBe(0);
  });
});

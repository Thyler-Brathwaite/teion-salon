import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { startDb } from '../support/db.js';
import { createProblemRepo, OTHER_FINGERPRINT } from '../../src/repositories/problemRepo.js';

const T = new Date('2026-11-04T14:30:00Z');
const DAY = 24 * 60 * 60 * 1000;
let ctx;
let repo;

beforeAll(async () => {
  ctx = await startDb();
});
afterAll(async () => {
  await ctx?.stop();
});
beforeEach(async () => {
  await ctx.reset();
  repo = createProblemRepo(ctx.models);
});

const entry = (over = {}) => ({
  fingerprint: 'fp-a',
  kind: 'server_error',
  area: 'POST /me/appointments',
  errName: 'TypeError',
  errCode: null,
  count: 1,
  people: [],
  firstAt: T,
  lastAt: T,
  lastRequestId: 'req-1',
  maxRows: 100,
  ...over,
});

describe('problem store (B6c, PRB-01..05)', () => {
  it('PRB-01 the first bump inserts a row; the next one adds to its count and moves its last time', async () => {
    await repo.bump(entry());
    const later = new Date(T.getTime() + 60_000);
    await repo.bump(entry({ count: 4, firstAt: later, lastAt: later, lastRequestId: 'req-2' }));
    const rows = await ctx.models.Problem.find().lean();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ fingerprint: 'fp-a', kind: 'server_error', area: 'POST /me/appointments', count: 5, lastRequestId: 'req-2', seenAt: null });
    expect(rows[0].firstSeenAt).toEqual(T);
    expect(rows[0].lastSeenAt).toEqual(later);
  });

  it('PRB-02 the model refuses fields outside its whitelist', async () => {
    await expect(ctx.models.Problem.create({ ...entry(), firstSeenAt: T, lastSeenAt: T, expireAt: T, message: 'secret' })).rejects.toThrow();
  });

  it('PRB-03 people are kept distinct and capped at 50', async () => {
    const hashes = (from, n) => Array.from({ length: n }, (_, i) => `h${from + i}`);
    await repo.bump(entry({ people: hashes(0, 30) }));
    await repo.bump(entry({ people: hashes(20, 30) })); // 10 overlap
    let row = await ctx.models.Problem.findOne({ fingerprint: 'fp-a' }).lean();
    expect(row.people).toHaveLength(50);
    await repo.bump(entry({ people: hashes(100, 5) }));
    row = await ctx.models.Problem.findOne({ fingerprint: 'fp-a' }).lean();
    expect(row.people).toHaveLength(50);
  });

  it('PRB-05 past maxRows a new kind folds into "Other problems"; expireAt is 30 days after the last time', async () => {
    await repo.bump(entry({ fingerprint: 'fp-1', maxRows: 2 }));
    await repo.bump(entry({ fingerprint: 'fp-2', maxRows: 2 }));
    await repo.bump(entry({ fingerprint: 'fp-3', kind: 'job_failed', area: 'standbySweep', count: 3, maxRows: 2 }));
    await repo.bump(entry({ fingerprint: 'fp-1', maxRows: 2 })); // an existing kind still counts on its own row
    const rows = await ctx.models.Problem.find().sort({ fingerprint: 1 }).lean();
    expect(rows.map((r) => r.fingerprint).sort()).toEqual(['fp-1', 'fp-2', OTHER_FINGERPRINT].sort());
    const other = rows.find((r) => r.fingerprint === OTHER_FINGERPRINT);
    expect(other).toMatchObject({ kind: 'other', area: 'other', count: 3 });
    expect(rows.find((r) => r.fingerprint === 'fp-1').count).toBe(2);
    expect(other.expireAt).toEqual(new Date(T.getTime() + 30 * DAY));
  });

  it('PRB-05b the Problem collection has a TTL index on expireAt and a unique fingerprint', async () => {
    const indexes = await ctx.models.Problem.collection.indexes();
    expect(indexes.find((i) => i.key.expireAt === 1)?.expireAfterSeconds).toBe(0);
    expect(indexes.find((i) => i.key.fingerprint === 1)?.unique).toBe(true);
  });
});

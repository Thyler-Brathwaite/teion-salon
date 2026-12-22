// OPS-LOAD-01..02 (Phase 7): 50 people reach for 10 times at once, through the real app on a real connection.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createFixedClock } from '../../src/lib/clock.js';
import { describeMongoUri } from '../../src/lib/mongoUri.js';
import { runLoadCheck } from '../../scripts/load-check.js';
import { startDb } from '../support/db.js';
import { T0 } from '../support/fixtures.js';

let ctx;
beforeAll(async () => {
  ctx = await startDb();
});
afterAll(async () => {
  await ctx?.stop();
});

const databases = async () => (await ctx.connection.db.admin().listDatabases()).databases.map((d) => d.name);

describe('load check', () => {
  it('OPS-LOAD-01: each time goes to exactly one person, everyone else is told, and nothing is left behind', async () => {
    const result = await runLoadCheck({ uri: ctx.replSet.getUri('salon_load_check'), clock: createFixedClock(T0) });
    expect(result).toMatchObject({ booked: 10, refused: 40, other: 0, mismatches: 0 });
    expect(result.p50Ms).toBeGreaterThan(0);
    expect(result.p95Ms).toBeGreaterThanOrEqual(result.p50Ms);
    expect(await databases()).not.toContain('salon_load_check');
  });

  it.each(['mongodb+srv://u:p@cluster.example.net/teion_salon', 'mongodb+srv://u:p@cluster.example.net/', 'mongodb://127.0.0.1:1/teion_load_check_old'])(
    'OPS-LOAD-02: refuses a database not named for it, before connecting: %s',
    async (uri) => {
      await expect(runLoadCheck({ uri })).rejects.toThrow(/_load_check/);
      await expect(runLoadCheck({ uri })).rejects.not.toThrow(/u:p/);
    },
  );
});

describe('describeMongoUri', () => {
  it.each([
    ['mongodb+srv://user:p%40ss@cluster.abc.mongodb.net/teion_salon?retryWrites=true', { host: 'cluster.abc.mongodb.net', name: 'teion_salon' }],
    ['mongodb://u:p@a.example:27017,b.example:27017/teion_salon?replicaSet=x', { host: 'a.example:27017,b.example:27017', name: 'teion_salon' }],
    ['mongodb://127.0.0.1:27017', { host: '127.0.0.1:27017', name: '' }],
  ])('names the host and database of %s, never the password', (uri, expected) => {
    expect(describeMongoUri(uri)).toEqual(expected);
  });
});

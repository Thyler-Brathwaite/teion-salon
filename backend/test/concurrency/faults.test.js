import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { claimKeys } from '../../src/domain/claims.js';
import { startDb } from '../support/db.js';
import { startTwoApps } from '../support/twoApps.js';
import { tt } from '../support/fixtures.js';

let ctx;
beforeAll(async () => {
  ctx = await startDb();
});
afterAll(async () => {
  await ctx?.stop();
});

const count = (model, filter = {}) => ctx.models[model].countDocuments(filter);

async function waitFor(check, ms = 5_000) {
  const until = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > until) throw new Error('waitFor timed out');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

const gate = () => {
  let open;
  let reached;
  const arrived = new Promise((resolve) => (reached = resolve));
  const opened = new Promise((resolve) => (open = resolve));
  return { arrived, open: () => open(), pause: () => (reached(), opened) };
};

describe('faults (08 §12)', () => {
  it('CON-07 a failure after the claims insert → 500; no appointment, claims, outbox, audit or completed idempotency record', async () => {
    const env = await startTwoApps(ctx);
    env.hooks[0].afterClaimInsert = () => {
      throw new Error('fail point: after claims insert');
    };
    const res = await env.customerBook(0, 'RET', 'STY', '2026-11-04T10:00');

    expect(res.status).toBe(500);
    for (const model of ['Appointment', 'SlotClaim', 'Outbox', 'AuditLog']) expect(await count(model), model).toBe(0);
    await waitFor(async () => (await count('IdempotencyKey')) === 0); // released after the 5xx
    expect(await count('IdempotencyKey', { state: 'completed' })).toBe(0);
  });

  it('F-IDM-01 a crash after commit, before the response → 500; the retry with the same key replays the 201 with the same id', async () => {
    const env = await startTwoApps(ctx);
    let crash = true;
    env.hooks[0].afterCommit = () => {
      if (crash) {
        crash = false;
        throw new Error('fail point: after commit');
      }
    };
    const key = randomUUID();
    const first = await env.customerBook(0, 'RET', 'STY', '2026-11-04T10:00', key);
    expect(first.status).toBe(500);

    const retry = await env.customerBook(1, 'RET', 'STY', '2026-11-04T10:00', key);
    expect(retry.status).toBe(201);
    const appointment = await ctx.models.Appointment.findOne().lean();
    expect(retry.body.id).toBe(String(appointment._id));
    expect(await count('Appointment')).toBe(1);
  });

  it('F-IDM-03 attempt A stalls, its lease expires, B takes over and commits; A resumes and never overwrites B’s 201', async () => {
    const env = await startTwoApps(ctx);
    const stall = gate();
    env.hooks[0].beforeTransaction = () => stall.pause();
    const key = randomUUID();

    const a = env.customerBook(0, 'RET', 'STY', '2026-11-04T10:00', key).then((r) => r);
    await Promise.race([stall.arrived, new Promise((_, reject) => setTimeout(() => reject(new Error('A never reached beforeTransaction')), 3_000))]);
    env.clock.advance(31_000); // past the 30 s lease
    const b = await env.customerBook(1, 'RET', 'STY', '2026-11-04T10:00', key);
    expect(b.status).toBe(201);

    stall.open();
    const late = await a;
    expect(late.status).toBe(409);
    await new Promise((resolve) => setTimeout(resolve, 100)); // let A's finish handler run

    const record = await ctx.models.IdempotencyKey.findOne({ key }).lean();
    expect(record).toMatchObject({ state: 'completed', responseStatus: 201, responseBody: { id: b.body.id } });
    expect(await count('Appointment')).toBe(1);
    const replay = await env.customerBook(0, 'RET', 'STY', '2026-11-04T10:00', key);
    expect(replay.status).toBe(201);
    expect(replay.body.id).toBe(b.body.id);
  });

  it('CLI-07b the owner suspends a client while their booking is past the middleware check → 403 CLIENT_NOT_APPROVED; no appointment', async () => {
    const env = await startTwoApps(ctx);
    const stall = gate();
    env.hooks[0].beforeTransaction = () => stall.pause();
    const booking = env.customerBook(0, 'RET', 'STY', '2026-11-04T10:00').then((r) => r);
    await stall.arrived;
    // The real suspend route, on the other instance
    const suspend = await env.post(1, `/admin/clients/${env.fx.clients.RET._id}/status`, 'user_owner1', { status: 'suspended', reason: 'Race test' }, null);
    expect(suspend.status, JSON.stringify(suspend.body)).toBe(200);
    stall.open();

    const res = await booking;
    expect(res.status, JSON.stringify(res.body)).toBe(403);
    expect(res.body.error).toMatchObject({ code: 'CLIENT_NOT_APPROVED', details: { status: 'suspended' } });
    expect(await count('Appointment')).toBe(0);
  });

  it('F-DB-04 a process killed mid-transaction after its claims insert: the slot is bookable again once the server ends that transaction; never 2 appointments', async () => {
    const env = await startTwoApps(ctx);
    const admin = ctx.connection.db.admin();
    await admin.command({ setParameter: 1, transactionLifetimeLimitSeconds: 5 });
    try {
      const slots = claimKeys(tt('2026-11-04T10:00'), tt('2026-11-04T11:15'), 15).map((d) => d.toISOString());
      const child = spawn(process.execPath, [fileURLToPath(new URL('../support/holdTxnChild.js', import.meta.url)), ctx.replSet.getUri('teion'), ctx.models.SlotClaim.collection.name, ...slots], {
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      await new Promise((resolve, reject) => {
        child.stdout.on('data', (chunk) => String(chunk).includes('ready') && resolve());
        child.on('exit', (code) => reject(new Error(`child exited early (${code})`)));
      });
      child.kill('SIGKILL');

      const key = randomUUID();
      const statuses = [];
      const until = Date.now() + 20_000;
      let res;
      do {
        res = await env.customerBook(0, 'RET', 'STY', '2026-11-04T10:00', key);
        statuses.push(res.status);
        if (res.status !== 201) await new Promise((resolve) => setTimeout(resolve, 250));
      } while (res.status !== 201 && Date.now() < until);

      expect(res.status, statuses.join(',')).toBe(201);
      expect(statuses.every((s) => s === 201 || s === 503), statuses.join(',')).toBe(true);
      expect(await count('Appointment')).toBe(1);
      expect(await count('SlotClaim')).toBe(5);
    } finally {
      await admin.command({ setParameter: 1, transactionLifetimeLimitSeconds: 60 });
    }
  });
});

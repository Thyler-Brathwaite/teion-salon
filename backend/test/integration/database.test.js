import { describe, it, expect, afterAll } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryReplSet, MongoMemoryServer } from 'mongodb-memory-server';
import { connectDatabase } from '../../src/lib/database.js';
import { buildApp } from '../support/buildApp.js';

const cleanup = [];
afterAll(async () => {
  for (const fn of cleanup.reverse()) await fn().catch(() => {});
});

describe('database connection', () => {
  it('F-DB-05: refuses to start against a standalone mongod (no replica set)', async () => {
    const standalone = await MongoMemoryServer.create();
    cleanup.push(() => standalone.stop());
    await expect(connectDatabase(standalone.getUri('teion'))).rejects.toThrow(/replica set/i);
  });

  it('connects to a replica set, and /ready reports it', async () => {
    const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    cleanup.push(() => replSet.stop());
    const db = await connectDatabase(replSet.getUri('teion'));
    cleanup.push(() => db.close());
    const { app } = buildApp({ deps: { db } });
    expect((await request(app).get('/api/v1/ready')).status).toBe(200);
  });

  it('applies the safety settings: writeConcern majority, no command buffering, strictQuery, sanitizeFilter', async () => {
    const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    cleanup.push(() => replSet.stop());
    const db = await connectDatabase(replSet.getUri('teion'));
    cleanup.push(() => db.close());
    expect(db.connection.getClient().writeConcern?.w ?? db.connection.getClient().options.writeConcern?.w).toBe('majority');
    expect(mongoose.get('bufferCommands')).toBe(false);
    expect(mongoose.get('strictQuery')).toBe(true);
    expect(mongoose.get('sanitizeFilter')).toBe(true);
  });

  it('F-DB-01: when the replica set stops, /ready → 503 within ~5 s and /health stays 200', async () => {
    const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    cleanup.push(() => replSet.stop());
    const db = await connectDatabase(replSet.getUri('teion'));
    cleanup.push(() => db.close());
    const { app } = buildApp({ deps: { db } });
    expect((await request(app).get('/api/v1/ready')).status).toBe(200);

    await replSet.stop({ doCleanup: false });
    const started = Date.now();
    const ready = await request(app).get('/api/v1/ready');
    expect(ready.status).toBe(503);
    expect(ready.body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(Date.now() - started).toBeLessThan(6_000);
    expect((await request(app).get('/api/v1/health')).status).toBe(200);
  });
});

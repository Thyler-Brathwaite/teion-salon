import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { createReplSet } from '../support/replSet.js';

// The fault-injection tests (F-DB-03*, CON-07) rely on MongoDB's failCommand
// fail point. This pins that the test replica set allows it.
let replSet;
let client;
beforeAll(async () => {
  replSet = await createReplSet();
  client = await mongoose.mongo.MongoClient.connect(replSet.getUri());
});
afterAll(async () => {
  await client?.close();
  await replSet?.stop();
});

describe('failCommand fail point', () => {
  it('fails the next insert once with the configured error, then lets inserts through', async () => {
    const admin = client.db('admin');
    await admin.command({
      configureFailPoint: 'failCommand',
      mode: { times: 1 },
      data: { failCommands: ['insert'], errorCode: 112 },
    });
    const probe = client.db('teion').collection('probe');
    await expect(probe.insertOne({ n: 1 })).rejects.toMatchObject({ code: 112 });
    await expect(probe.insertOne({ n: 2 })).resolves.toBeTruthy();
    expect(await probe.countDocuments()).toBe(1);
  });
});

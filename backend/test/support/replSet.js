import { MongoMemoryReplSet } from 'mongodb-memory-server';

// enableTestCommands lets fault-injection tests use the failCommand fail point
// (F-DB-03*, CON-07). It is never set outside tests.
export const createReplSet = () =>
  MongoMemoryReplSet.create({
    replSet: { count: 1 },
    instanceOpts: [{ args: ['--setParameter', 'enableTestCommands=1'] }],
  });

import mongoose from 'mongoose';
import { serviceUnavailable } from './errors.js';

// Fail fast instead of queueing commands while disconnected (CH-4).
mongoose.set('bufferCommands', false);
mongoose.set('strictQuery', true);
mongoose.set('sanitizeFilter', true);

const PING_TIMEOUT_MS = 5_000;

// The no-overlap guarantee needs multi-document transactions, so a standalone
// mongod is refused at startup (CH-9).
async function assertTransactionsSupported(connection) {
  const hello = await connection.db.admin().command({ hello: 1 });
  if (!hello.setName) {
    throw new Error('MongoDB must be a replica set (transactions are required). Use Atlas or a local replica set.');
  }
  const session = await connection.startSession();
  try {
    await session.withTransaction(async () => {
      await connection.db.collection('startupChecks').findOne({}, { session });
    });
  } finally {
    await session.endSession();
  }
}

export async function connectDatabase(uri, { serverSelectionTimeoutMS = 5_000 } = {}) {
  const connection = mongoose.createConnection(uri, {
    serverSelectionTimeoutMS,
    maxPoolSize: 5,
    w: 'majority',
    readPreference: 'primary',
  });
  try {
    await connection.asPromise();
    await assertTransactionsSupported(connection);
  } catch (err) {
    await connection.close().catch(() => {});
    throw err;
  }

  return {
    connection,
    async ping() {
      let timer;
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(serviceUnavailable()), PING_TIMEOUT_MS);
      });
      try {
        await Promise.race([connection.db.admin().command({ ping: 1 }), timeout]);
      } finally {
        clearTimeout(timer);
      }
    },
    close: () => connection.close(),
  };
}

import mongoose from 'mongoose';

// F-DB-04 child process: opens a booking-style transaction, inserts slot claims
// and then hangs, so the test can kill it mid-transaction.
// Args: <mongodb uri> <claims collection> <slotStart ISO>...
const [uri, collection, ...slots] = process.argv.slice(2);
const client = await mongoose.mongo.MongoClient.connect(uri);
const session = client.startSession();
session.startTransaction({ readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
await client
  .db()
  .collection(collection)
  .insertMany(
    slots.map((slotStart) => ({ resourceId: 'teion', slotStart: new Date(slotStart), holderType: 'appointment', holderId: new mongoose.Types.ObjectId(), expiresAt: null })),
    { session },
  );
process.stdout.write('ready\n');
setInterval(() => {}, 60_000);

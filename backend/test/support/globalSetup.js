import { MongoBinary } from 'mongodb-memory-server';

// Resolve (and on first run download) the mongod binary once, before any test
// file starts. Files that start replica sets in parallel otherwise race on the
// binary's lock file and fail with UnableToUnlockLockfileError. Workers spawn
// after this runs, so they inherit the path and skip the lock entirely.
export default async function setup() {
  process.env.MONGOMS_SYSTEM_BINARY = await MongoBinary.getPath();
}

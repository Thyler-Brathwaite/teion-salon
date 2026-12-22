import { connectDatabase } from '../../src/lib/database.js';
import { registerModels } from '../../src/repositories/models.js';
import { ensureIndexes } from '../../src/repositories/migrate.js';
import { createReplSet } from './replSet.js';

// One replica set per test file, connected the production way (CH-9 check
// included). reset() empties every collection but keeps the indexes.
export async function startDb() {
  const replSet = await createReplSet();
  const db = await connectDatabase(replSet.getUri('teion'));
  const models = registerModels(db.connection);
  await ensureIndexes(models);
  return {
    replSet,
    db,
    connection: db.connection,
    models,
    async reset() {
      await Promise.all(Object.values(models).map((model) => model.deleteMany({})));
    },
    async stop() {
      await db.close();
      await replSet.stop();
    },
  };
}

import { defineConfig } from 'vitest/config';

const shared = {
  // Downloads the mongod binary once and shares its path with every worker
  globalSetup: ['test/support/globalSetup.js'],
  testTimeout: 30_000,
  // The first run downloads a MongoDB binary for mongodb-memory-server
  hookTimeout: 300_000,
};

export default defineConfig({
  test: {
    projects: [
      { test: { ...shared, name: 'default', include: ['test/**/*.test.js'], exclude: ['test/concurrency/**'] } },
      // Races are timing-sensitive: one file at a time, after the default project
      { test: { ...shared, name: 'concurrency', include: ['test/concurrency/**/*.test.js'], fileParallelism: false, testTimeout: 60_000, sequence: { groupOrder: 1 } } },
    ],
  },
});

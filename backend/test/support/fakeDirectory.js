// Test stand-in for the Clerk directory: emails by Clerk user ID. Never calls the network.
export function createFakeDirectory(emails = {}) {
  const directory = {
    emails,
    fail: false,
    existing: null, // a Set of user ids still in Clerk; null: everyone is
    async getVerifiedEmail(userId) {
      if (directory.fail) throw new Error('clerk directory unavailable');
      return directory.emails[userId] ?? null;
    },
    async existingUserIds(userIds) {
      if (directory.fail) throw new Error('clerk directory unavailable');
      return new Set(userIds.filter((id) => !directory.existing || directory.existing.has(id)));
    },
  };
  return directory;
}

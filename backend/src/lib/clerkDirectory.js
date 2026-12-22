import { createClerkClient } from '@clerk/backend';

// Reads a user's verified primary email from Clerk (the only source of a
// client's email, never a request body). Network errors propagate; the caller
// decides how to degrade.
export function createClerkDirectory({ secretKey, clerkClient = createClerkClient({ secretKey }) }) {
  return {
    async getVerifiedEmail(userId) {
      const user = await clerkClient.users.getUser(userId);
      const primary = (user.emailAddresses ?? []).find((e) => e.id === user.primaryEmailAddressId);
      if (!primary || primary.verification?.status !== 'verified') return null;
      return primary.emailAddress.toLowerCase();
    },

    // Which of these users Clerk still has, 100 at a time (its limit). Any failure rejects the whole answer.
    async existingUserIds(userIds) {
      const found = new Set();
      for (let i = 0; i < userIds.length; i += 100) {
        const { data } = await clerkClient.users.getUserList({ userId: userIds.slice(i, i + 100), limit: 100 });
        for (const user of data) found.add(user.id);
      }
      return found;
    },
  };
}

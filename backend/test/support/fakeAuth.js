// Test-only identity: the caller's Clerk user ID comes from the x-test-user header.
// Never wired in production; createApp refuses it when NODE_ENV=production (AUTH-11).
export function createFakeAuth() {
  return {
    kind: 'fake',
    async authenticate(req) {
      const userId = req.get('x-test-user');
      return userId ? { userId } : null;
    },
  };
}

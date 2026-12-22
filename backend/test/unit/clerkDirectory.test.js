import { describe, it, expect } from 'vitest';
import { createClerkDirectory } from '../../src/lib/clerkDirectory.js';

const stub = (user) => ({ users: { getUser: async () => user } });
const email = (id, emailAddress, status) => ({ id, emailAddress, verification: status ? { status } : null });

describe('clerk directory', () => {
  it('returns the verified primary email, lowercased', async () => {
    const dir = createClerkDirectory({ clerkClient: stub({ primaryEmailAddressId: 'e1', emailAddresses: [email('e1', 'Ann@Example.com', 'verified')] }) });
    expect(await dir.getVerifiedEmail('u')).toBe('ann@example.com');
  });
  it('unverified primary -> null', async () => {
    const dir = createClerkDirectory({ clerkClient: stub({ primaryEmailAddressId: 'e1', emailAddresses: [email('e1', 'a@b.co', 'unverified')] }) });
    expect(await dir.getVerifiedEmail('u')).toBeNull();
  });
  it('verified non-primary only -> null', async () => {
    const dir = createClerkDirectory({ clerkClient: stub({ primaryEmailAddressId: 'e1', emailAddresses: [email('e1', 'a@b.co', null), email('e2', 'c@d.co', 'verified')] }) });
    expect(await dir.getVerifiedEmail('u')).toBeNull();
  });
  it('no primary -> null', async () => {
    const dir = createClerkDirectory({ clerkClient: stub({ primaryEmailAddressId: null, emailAddresses: [] }) });
    expect(await dir.getVerifiedEmail('u')).toBeNull();
  });
  it('OPS-REST-04: existingUserIds asks for 100 at a time and answers who Clerk still has', async () => {
    const ids = Array.from({ length: 250 }, (_, i) => `user_${i}`);
    const asked = [];
    const getUserList = async ({ userId, limit }) => {
      asked.push([userId.length, limit]);
      return { data: userId.filter((id) => id !== 'user_7' && id !== 'user_249').map((id) => ({ id })) };
    };
    const found = await createClerkDirectory({ clerkClient: { users: { getUserList } } }).existingUserIds(ids);
    expect(asked).toEqual([[100, 100], [100, 100], [50, 100]]);
    expect(ids.filter((id) => !found.has(id))).toEqual(['user_7', 'user_249']);
  });
  it('OPS-REST-04: existingUserIds fails whole when one batch does, and asks nothing for nobody', async () => {
    let calls = 0;
    const getUserList = async () => {
      calls += 1;
      if (calls === 2) throw new Error('network');
      return { data: [] };
    };
    const dir = createClerkDirectory({ clerkClient: { users: { getUserList } } });
    // an empty userId filter would mean every user
    expect(await dir.existingUserIds([])).toEqual(new Set());
    expect(calls).toBe(0);
    await expect(dir.existingUserIds(Array.from({ length: 101 }, (_, i) => `u${i}`))).rejects.toThrow('network');
  });
  it('errors propagate', async () => {
    const dir = createClerkDirectory({ clerkClient: { users: { getUser: async () => { throw new Error('network'); } } } });
    await expect(dir.getVerifiedEmail('u')).rejects.toThrow('network');
  });
});

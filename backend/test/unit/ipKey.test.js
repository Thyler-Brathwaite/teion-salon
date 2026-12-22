import { describe, expect, it } from 'vitest';
import { byIp } from '../../src/middleware/rateLimit.js';

// SEC-02e (Phase 7 security review): one home connection gets billions of IPv6 addresses (a /64), so counting each
// address on its own lets one person have as many limits as they like.
describe('byIp (SEC-02e)', () => {
  const key = (ip) => byIp({ ip });

  it('counts a whole IPv6 /64 as one visitor, however the address is written', () => {
    const one = key('2001:db8:1:2:aaaa:bbbb:cccc:dddd');
    expect(key('2001:db8:1:2::1')).toBe(one);
    expect(key('2001:0DB8:0001:0002:0:0:0:9')).toBe(one);
    expect(key('2001:db8:1:3::1')).not.toBe(one);
    expect(key('2001:db8::1')).toBe(key('2001:db8:0:0:5::1'));
  });

  it('keeps IPv4 addresses apart, also when written as IPv6', () => {
    expect(key('203.0.113.9')).not.toBe(key('203.0.113.10'));
    expect(key('::ffff:203.0.113.9')).toBe(key('203.0.113.9'));
  });

  it('still answers for an address it cannot read', () => {
    expect(key(undefined)).toBe('ip:undefined');
  });
});

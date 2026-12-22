import { describe, expect, it } from 'vitest';
import { proxyHop } from '../../src/lib/proxyHops.js';

// OPS-IP-02 (Phase 7): which entry of X-Forwarded-For is the visitor, counted from the right. That number is
// the right TRUST_PROXY_HOPS.
describe('proxyHop', () => {
  it.each([
    ['9.9.9.9, 10.0.0.1', '9.9.9.9', 2],
    ['9.9.9.9', '9.9.9.9', 1],
    ['  9.9.9.9 ,10.0.0.1,10.0.0.2 ', ' 9.9.9.9 ', 3],
    // a forged entry equal to the visitor's own address doesn't move the count: the one nearest us is real
    ['9.9.9.9, 9.9.9.9, 10.0.0.1', '9.9.9.9', 2],
    ['1.1.1.1, 10.0.0.1', '9.9.9.9', null],
    [undefined, '9.9.9.9', null],
    ['9.9.9.9', undefined, null],
    ['', '', null],
  ])('%j with Cloudflare saying %j → %j', (forwardedFor, cfConnectingIp, expected) => {
    expect(proxyHop(forwardedFor, cfConnectingIp)).toBe(expected);
  });
});

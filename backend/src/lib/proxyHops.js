// Where the visitor's address sits in X-Forwarded-For, counted from the right starting at 1: the number
// TRUST_PROXY_HOPS must be. Cloudflare, in front of Render, names the visitor in CF-Connecting-IP. null when it
// can't be told. Only the number is ever logged, never an address (SEC-05).
export function proxyHop(forwardedFor, cfConnectingIp) {
  const visitor = cfConnectingIp?.trim();
  if (!visitor || !forwardedFor) return null;
  const at = forwardedFor.split(',').reverse().findIndex((entry) => entry.trim() === visitor);
  return at === -1 ? null : at + 1;
}

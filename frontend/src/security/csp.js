// What the site's pages may load, run and talk to (Phase 7; 10 §13). Clerk's list is from its own guide:
// the Frontend API host, Cloudflare's robot check and Clerk's fraud-protection hosts.
const CLERK_PROTECT = 'https://*.protect.clerk.com'
const ROBOT_CHECK = 'https://challenges.cloudflare.com'

// The Frontend API host inside a publishable key: pk_live_ or pk_test_, then base64 of "host$". null for anything else.
export function clerkHost(publishableKey) {
  const encoded = /^pk_(?:live|test)_([A-Za-z0-9+/]+=*)$/.exec(publishableKey ?? '')?.[1]
  if (!encoded) return null
  let text
  try {
    text = atob(encoded)
  } catch {
    return null
  }
  return /^([a-z0-9-]+(?:\.[a-z0-9-]+)+)\$$/i.exec(text)?.[1] ?? null
}

// scriptHashes: one 'sha256-…' source, quotes included, for each inline script in the page
export function buildCsp({ apiUrl, clerkHost: host, scriptHashes }) {
  const clerk = host ? [`https://${host}`] : []
  const directives = {
    'default-src': ["'self'"],
    'script-src': ["'self'", ...scriptHashes, ...clerk, ROBOT_CHECK, CLERK_PROTECT],
    // :* because Clerk serves these hosts on other ports too
    'connect-src': ["'self'", new URL(apiUrl).origin, ...clerk, `${CLERK_PROTECT}:*`],
    'img-src': ["'self'", 'data:', 'https://img.clerk.com'],
    'font-src': ["'self'", 'data:'],
    // Clerk and Motion write styles while the page runs
    'style-src': ["'self'", "'unsafe-inline'"],
    'worker-src': ["'self'", 'blob:'],
    'frame-src': [ROBOT_CHECK, CLERK_PROTECT],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
  }
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(' ')}`)
    .join('; ')
}

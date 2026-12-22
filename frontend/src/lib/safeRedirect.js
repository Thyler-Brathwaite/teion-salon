// Only same-origin paths may be used as a post-sign-in redirect.
// Rejects protocol-relative ("//", "/\"), backslashes, control characters
// (tabs and newlines browsers strip), and anything not starting with "/".
// Clerk's own "Sign up" and "Sign in" links pass a full address: one on this site is taken as its path, which then
// meets the same rules. The "/" after the origin is part of the match, so no other host can look like ours.
const SAME_ORIGIN_START = /^\/(?![/\\])/

function hasForbiddenCharacter(value) {
  for (const ch of value) {
    const code = ch.codePointAt(0)
    if (code <= 0x1f || code === 0x7f || ch === '\\') return true
  }
  return false
}

export function safeRedirect(value) {
  if (typeof value !== 'string') return '/'
  const { origin } = window.location
  const path = value.startsWith(`${origin}/`) ? value.slice(origin.length) : value
  if (!SAME_ORIGIN_START.test(path) || hasForbiddenCharacter(path)) return '/'
  return path
}

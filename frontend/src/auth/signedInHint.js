// F7.0 (F70-E): "this browser was signed in last time", so the landing page loads Clerk at once for people who
// are probably signed in and the header can show Account. A hint for the header only: it holds no token or
// identity, never lets anyone past a guard (they always wait for Clerk), and the backend never sees it.
// Storage that refuses access (private modes, blocked storage) reads as "no hint".
export const HINT_KEY = 'teion:signed-in-hint'

export function readSignedInHint() {
  try {
    return window.localStorage.getItem(HINT_KEY) === '1'
  } catch {
    return false
  }
}

export function writeSignedInHint(on) {
  try {
    if (on) window.localStorage.setItem(HINT_KEY, '1')
    else window.localStorage.removeItem(HINT_KEY)
  } catch {
    // no storage: nothing to remember
  }
}

// Weighted ("smooth") scrolling with Lenis, on desktops only (C9, 01 §3.26). OD-31 records how scrolling
// worked before this and how to undo it: set SMOOTH_SCROLL_ENABLED to false and everything falls back to the
// browser's own scrolling, in-page glides included (scrollToSection checks whether Lenis is running).
export const SMOOTH_SCROLL_ENABLED = true

// Only a mouse or trackpad (never a touch screen), and only when the user hasn't asked for less motion
const WANTED = ['(pointer: fine)', '(prefers-reduced-motion: no-preference)']
const GLIDE = { block: 'start', behavior: 'smooth' }

let lenis = null
let starting = null

function wanted() {
  return SMOOTH_SCROLL_ENABLED && typeof window.matchMedia === 'function' && WANTED.every((q) => window.matchMedia(q).matches)
}

// Starts Lenis once. It is loaded only here, so phones never download it.
export function startSmoothScroll() {
  if (lenis || starting || !wanted()) return starting ?? Promise.resolve(lenis)
  starting = import('lenis').then(({ default: Lenis }) => {
    lenis = new Lenis({
      lerp: 0.12,
      autoRaf: true,
      // A box that can scroll (Clerk's settings window, a long note) scrolls itself (final review)
      allowNestedScroll: true,
      // A dialog (the menu sheet, the cancel sheet) scrolls by itself, natively
      prevent: (node) => Boolean(node?.closest?.('dialog')),
    })
    starting = null
    return lenis
  })
  return starting
}

export function isSmoothScrolling() {
  return lenis !== null
}

// Glides to an in-page section. With Lenis running, it first syncs Lenis to `from` (where the caller has just
// put the page) and lets Lenis glide; Lenis honours the section's scroll-margin-top itself, so it stops under
// the sticky header with no extra offset. Otherwise it is the browser's smooth scrollIntoView, as before C9.
export function scrollToSection(el, { from } = {}) {
  if (!lenis) {
    el.scrollIntoView(GLIDE)
    return
  }
  // A page that has just mounted (the landing, after /consultation) is taller than the one Lenis measured
  lenis.resize()
  if (typeof from === 'number') lenis.scrollTo(from, { immediate: true, force: true })
  lenis.scrollTo(el, { offset: 0, force: true })
}

// Drops any glide in progress and takes the page's real position (final review: Lenis ignores native scrolls
// while gliding, so a page opened mid-glide kept the old page's momentum, and Back lost its place). Called on
// every navigation, after the router has set the new position.
export function haltSmoothScroll() {
  lenis?.reset()
}

// For tests and hot reloads
export function stopSmoothScroll() {
  lenis?.destroy()
  lenis = null
  starting = null
}

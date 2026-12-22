import { useCallback } from 'react'

const NO_PREFERENCE = '(prefers-reduced-motion: no-preference)'

// True unless the user has asked for less motion (or the browser can't tell).
export function motionAllowed() {
  return typeof window.matchMedia === 'function' && window.matchMedia(NO_PREFERENCE).matches
}

// Holds a landing moment back until the part that moves is first seen, then lets it play once (09 §14).
// Attach the returned ref to the moving part itself, or the nearest wrapper of it, never the whole section (C5:
// a section's top edge arrives long before a part lower down is on screen). Its CSS reads data-reveal="pending"
// (held back) and "seen" (plays).
// The mark is set in the commit, before the first paint. With reduced motion or no IntersectionObserver
// nothing is marked, so nothing is ever hidden. The callback is stable, so a re-render never resets it.
export default function useReveal() {
  return useCallback((node) => {
    if (!node || node.dataset.reveal === 'seen') return undefined
    if (!motionAllowed() || typeof IntersectionObserver === 'undefined') return undefined
    node.dataset.reveal = 'pending'
    // Seen once its top reaches 75 % of the way down the screen (C5, 01 §3.26), so the reader sees it play.
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        node.dataset.reveal = 'seen'
        observer.disconnect()
      },
      { threshold: 0, rootMargin: '0px 0px -25% 0px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
}

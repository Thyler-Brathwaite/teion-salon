import { useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'
import { hasNavigated } from './routeFocus.js'
import { scrollToSection } from './smoothScroll.js'
import { motionAllowed } from './useReveal.js'

// The location whose glide has started. The page can mount a second time on the same location (React's
// StrictMode does it on the dev server, a few ms in); that mount must not put the page back at the top mid-glide.
let glidedKey = null

const JUMP = { block: 'start' }

// The id a hash names, or null when it can't be decoded.
function idOf(hash) {
  try {
    return decodeURIComponent(hash.slice(1))
  } catch {
    return null
  }
}

// Scrolls to the element named by the URL hash, on first render and whenever the link is followed.
// A followed link glides there unless the user asked for less motion (09 §14); the first load jumps.
// After a followed link (not on first load) the target also takes focus, so the next Tab continues
// inside it; this runs after the menu sheet's close, which puts focus back on the Menu button.
// Web fonts and images settling can move the target, so it scrolls again once they have loaded,
// unless the user has started scrolling, touching or typing by then.
// Back and Forward are left alone: <ScrollRestoration> puts the reader back where they were. (The first
// load is a POP too, but nothing has been navigated yet, so a deep link still lands on its section.)
export default function useHashScroll() {
  const { hash, key } = useLocation()
  const restoring = useNavigationType() === 'POP' && hasNavigated()
  const lastKey = useRef(null)

  // Where the glide starts. React Router's <ScrollRestoration> jumps to the hash in its own layout effect,
  // which runs after this one (it comes later in the tree). So this one notes where the page was: where the
  // reader was on this page, or the top when arriving from another page. Once the commit is over, before the
  // next paint, it puts the page back there and glides.
  useLayoutEffect(() => {
    const samePage = lastKey.current !== null && lastKey.current !== key
    lastKey.current = key
    const from = samePage ? window.scrollY : 0
    const id = hash ? idOf(hash) : null
    if (!id || restoring || !hasNavigated() || !motionAllowed() || glidedKey === key) return undefined
    let cancelled = false
    queueMicrotask(() => {
      const el = document.getElementById(id)
      if (cancelled || !el) return
      glidedKey = key
      // Put the page back where it was natively first (the router has already jumped); then the glide, by
      // Lenis when it runs (C9), which is told where it now is, or by the browser
      window.scrollTo(0, from)
      scrollToSection(el, { from })
    })
    return () => {
      cancelled = true
    }
  }, [hash, key, restoring])

  useEffect(() => {
    if (!hash || restoring) return undefined
    const id = idOf(hash)
    if (id === null) return undefined
    let cancelled = false
    let userMoved = false
    const glide = hasNavigated() && motionAllowed()
    const target = () => document.getElementById(id)
    // the late re-scroll glides too, so it retargets the glide instead of cutting it short
    const scroll = () => {
      if (cancelled || userMoved) return
      const el = target()
      if (!el) return
      if (glide) scrollToSection(el)
      else el.scrollIntoView(JUMP)
    }
    const first = () => {
      if (cancelled) return
      const el = target()
      if (!el) return
      if (!glide) el.scrollIntoView(JUMP) // a glide has already started, before the paint (above)
      if (hasNavigated()) {
        if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1')
        el.focus({ preventScroll: true })
      }
    }
    const frame = requestAnimationFrame(first)
    const settled = () => requestAnimationFrame(scroll)
    const stop = () => {
      userMoved = true
    }
    const INPUT = ['wheel', 'touchstart', 'keydown']
    for (const type of INPUT) window.addEventListener(type, stop, { passive: true, once: true })
    document.fonts?.ready.then(settled)
    if (document.readyState !== 'complete') window.addEventListener('load', settled, { once: true })
    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
      window.removeEventListener('load', settled)
      for (const type of INPUT) window.removeEventListener(type, stop)
    }
  }, [hash, key, restoring])
}

// Step D, idea 12: a choice made by pointer runs inside a view transition of type 'choice', so the one element
// named for it (the chosen time, Times.css) glides from the old place to the new, and the page itself doesn't
// cross-fade. Keys, reduced motion and browsers without typed view transitions just choose.
export function typedTransitions() {
  return (
    typeof document !== 'undefined' &&
    typeof document.startViewTransition === 'function' &&
    typeof window.ViewTransition !== 'undefined' &&
    'types' in window.ViewTransition.prototype
  )
}

export function chooseWithGlide(viaPointer, choose) {
  const motion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: no-preference)').matches
  if (!viaPointer || !motion || !typedTransitions()) {
    choose({ flushSync: false })
    return
  }
  // the update must reach the DOM inside the callback, so the router flushes it synchronously
  document.startViewTransition({ update: () => choose({ flushSync: true }), types: ['choice'] })
}

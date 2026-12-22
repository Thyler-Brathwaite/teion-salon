import { useEffect, useState } from 'react'

// F7.0 (F70-C): true once the element is within `rootMargin` of the screen, then true for good. Sections set
// their background photo only then, so photos far down the page don't compete with the hero's. Without
// IntersectionObserver (old WebViews) it is true at once.
export default function useNearScreen(ref, rootMargin = '800px 0px') {
  const [near, setNear] = useState(() => typeof window.IntersectionObserver === 'undefined')
  useEffect(() => {
    const el = ref.current
    if (near || !el) return undefined
    const observer = new window.IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true)
          observer.disconnect()
        }
      },
      { rootMargin },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref, rootMargin, near])
  return near
}

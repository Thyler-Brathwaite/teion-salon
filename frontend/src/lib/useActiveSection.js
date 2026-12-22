import { useEffect, useState } from 'react'

// The share of the screen's height where a section counts as "being read" (B3).
export const READING_LINE = 0.35

// Which of `ids` the reader is in: the last one (in page order) whose top has passed a line 35 % down the
// screen, or null while none has (the hero). A section that isn't linked (Meet Teion) belongs to the linked
// one above it. Read on scroll and resize, at most once per frame; off when `enabled` is false.
export default function useActiveSection(ids, enabled = true) {
  const [active, setActive] = useState(null)
  const key = ids.join(' ')

  useEffect(() => {
    // Off, the hook answers null below; the next time it is on, it reads the page at once
    if (!enabled) return undefined
    const list = key.split(' ')
    let frame = 0
    const read = () => {
      frame = 0
      const line = window.innerHeight * READING_LINE
      let found = null
      for (const id of list) {
        const el = document.getElementById(id)
        if (el && el.getBoundingClientRect().top <= line) found = id
      }
      setActive(found)
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(read)
    }
    read()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    return () => {
      if (frame) cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
    }
  }, [key, enabled])

  return enabled ? active : null
}

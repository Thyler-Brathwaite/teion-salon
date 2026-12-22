import { useEffect, useState } from 'react'

// Busy, then done (owner's pick R, 2026-12-08): true for `ms` after a mutation succeeds, so a button that stays
// on screen can show a ✓. Keyed by the mutation's submittedAt, so a second success starts the time again and a
// new press (no longer a success) hides it at once. Takes any { isSuccess, submittedAt } (a TanStack mutation).
// Only the timer writes state: the success itself is read during render.
export function useJustDone({ isSuccess, submittedAt }, ms = 1200) {
  const [expiredFor, setExpiredFor] = useState(null)
  useEffect(() => {
    if (!isSuccess) return undefined
    const timer = setTimeout(() => setExpiredFor(submittedAt), ms)
    return () => clearTimeout(timer)
  }, [isSuccess, submittedAt, ms])
  return Boolean(isSuccess) && expiredFor !== submittedAt
}

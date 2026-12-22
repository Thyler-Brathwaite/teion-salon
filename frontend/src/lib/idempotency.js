// Intent keys for non-idempotent writes. The key is kept in sessionStorage so a
// reload retries with the same key. settle() drops it unless the error means the
// outcome is unknown (network, 5xx, or a request still in progress).
import { useCallback, useState } from 'react'

export const INTENT_PREFIX = 'teion:idem:'
// The booking attempt with an unknown outcome (F5-Q); cleared with the keys on sign-out
export const UNKNOWN_BOOKING_KEY = 'teion:unknown-booking'

export function keepsKey(error) {
  if (!error) return false
  return error.status === 0 || error.status >= 500 || error.code === 'REQUEST_IN_PROGRESS'
}

function storageKey(intent) {
  return INTENT_PREFIX + intent
}

// The key for an intent, created and stored on first use (F4-I: called at submit time).
export function intentKey(intent) {
  const stored = sessionStorage.getItem(storageKey(intent))
  if (stored) return stored
  const created = crypto.randomUUID()
  sessionStorage.setItem(storageKey(intent), created)
  return created
}

// Drops the intent's key unless the outcome is unknown. Returns true when it was dropped.
export function settleIntent(intent, error) {
  if (keepsKey(error)) return false
  sessionStorage.removeItem(storageKey(intent))
  return true
}

// A short stable hash (djb2, base 36) so an intent can name a body part such as a note.
export function hashText(text) {
  let h = 5381
  for (let i = 0; i < text.length; i += 1) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0
  return h.toString(36)
}

export function useIdempotencyKey(intent) {
  // The key is read from storage on every render, so after settle() removes it
  // the re-render below stores and returns a fresh one.
  const [, setVersion] = useState(0)
  const key = intentKey(intent)

  const settle = useCallback(
    (error) => {
      if (settleIntent(intent, error)) setVersion((v) => v + 1)
    },
    [intent],
  )

  return { key, settle }
}

export function clearIntentKeys() {
  const doomed = []
  for (let i = 0; i < sessionStorage.length; i += 1) {
    const name = sessionStorage.key(i)
    if (name?.startsWith(INTENT_PREFIX)) doomed.push(name)
  }
  doomed.forEach((name) => sessionStorage.removeItem(name))
  sessionStorage.removeItem(UNKNOWN_BOOKING_KEY)
}

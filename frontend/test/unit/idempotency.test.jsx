// FE-API-10: intent keys live in sessionStorage and survive reloads.
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ApiError } from '../../src/api/errors.js'
import { clearIntentKeys, useIdempotencyKey } from '../../src/lib/idempotency.js'

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

describe('FE-API-10 intent keys', () => {
  it('gives the same key across a rerender and across a reload', () => {
    const first = renderHook(() => useIdempotencyKey('booking'))
    const key = first.result.current.key
    first.rerender()
    expect(first.result.current.key).toBe(key)
    first.unmount()

    const reloaded = renderHook(() => useIdempotencyKey('booking'))
    expect(reloaded.result.current.key).toBe(key)
  })

  it('uses a UUID v4 key', () => {
    const { result } = renderHook(() => useIdempotencyKey('booking'))
    expect(result.current.key).toMatch(UUID_V4)
  })

  it('gives a different key when the intent changes', () => {
    const { result, rerender } = renderHook(({ intent }) => useIdempotencyKey(intent), {
      initialProps: { intent: 'a' },
    })
    const first = result.current.key
    rerender({ intent: 'b' })
    expect(result.current.key).not.toBe(first)
  })

  it('forgets the key after settle(null) and after a 422', () => {
    for (const error of [null, new ApiError({ status: 422, code: 'SLOT_IN_PAST' })]) {
      const first = renderHook(() => useIdempotencyKey('booking'))
      const key = first.result.current.key
      act(() => first.result.current.settle(error))
      expect(first.result.current.key).not.toBe(key)
      first.unmount()
      // The old key is gone from storage; the hook has stored its fresh key.
      expect(sessionStorage.getItem('teion:idem:booking')).not.toBe(key)

      const next = renderHook(() => useIdempotencyKey('booking'))
      expect(next.result.current.key).not.toBe(key)
      next.unmount()
    }
  })

  it('keeps the key after a network error, a 503 or REQUEST_IN_PROGRESS', () => {
    const kept = [
      new ApiError({ status: 0, code: 'NETWORK_ERROR' }),
      new ApiError({ status: 503, code: 'BOOKING_BUSY_RETRY' }),
      new ApiError({ status: 409, code: 'REQUEST_IN_PROGRESS' }),
    ]
    for (const error of kept) {
      const { result, unmount } = renderHook(() => useIdempotencyKey('booking'))
      const key = result.current.key
      act(() => result.current.settle(error))
      expect(result.current.key).toBe(key)
      expect(sessionStorage.getItem('teion:idem:booking')).toBe(key)
      unmount()
    }
  })

  it('clearIntentKeys removes only prefixed keys', () => {
    sessionStorage.setItem('teion:idem:a', 'x')
    sessionStorage.setItem('teion:idem:b', 'y')
    sessionStorage.setItem('other', 'z')
    clearIntentKeys()
    expect(sessionStorage.getItem('teion:idem:a')).toBeNull()
    expect(sessionStorage.getItem('teion:idem:b')).toBeNull()
    expect(sessionStorage.getItem('other')).toBe('z')
  })
})

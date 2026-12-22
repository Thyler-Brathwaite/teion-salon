// FE-BUSY-01: useJustDone is true for 1.2 s after a mutation succeeds (owner's pick R, 2026-12-08), never after
// an error, and a second success starts the 1.2 s again.
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useJustDone } from '../../src/lib/useJustDone.js'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

const idle = { isSuccess: false, isError: false, submittedAt: 0 }

describe('FE-BUSY-01: useJustDone', () => {
  it('goes true on success and false 1200 ms later', () => {
    const { result, rerender } = renderHook((m) => useJustDone(m), { initialProps: idle })
    expect(result.current).toBe(false)
    rerender({ isSuccess: true, isError: false, submittedAt: 100 })
    expect(result.current).toBe(true)
    act(() => vi.advanceTimersByTime(1199))
    expect(result.current).toBe(true)
    act(() => vi.advanceTimersByTime(1))
    expect(result.current).toBe(false)
  })

  it('stays false after an error', () => {
    const { result, rerender } = renderHook((m) => useJustDone(m), { initialProps: idle })
    rerender({ isSuccess: false, isError: true, submittedAt: 100 })
    expect(result.current).toBe(false)
  })

  it('a second success starts the 1200 ms again', () => {
    const { result, rerender } = renderHook((m) => useJustDone(m), { initialProps: idle })
    rerender({ isSuccess: true, isError: false, submittedAt: 100 })
    act(() => vi.advanceTimersByTime(1000))
    rerender({ isSuccess: true, isError: false, submittedAt: 200 })
    act(() => vi.advanceTimersByTime(1000))
    expect(result.current).toBe(true)
    act(() => vi.advanceTimersByTime(200))
    expect(result.current).toBe(false)
  })

  it('a new press while done hides the mark (the mutation is no longer a success)', () => {
    const { result, rerender } = renderHook((m) => useJustDone(m), { initialProps: idle })
    rerender({ isSuccess: true, isError: false, submittedAt: 100 })
    rerender({ isSuccess: false, isError: false, submittedAt: 200, isPending: true })
    expect(result.current).toBe(false)
  })
})

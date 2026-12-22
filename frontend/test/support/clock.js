import { vi } from 'vitest'

// "Now" in every booking test: Mon 2 Nov 2026, 08:00 Trinidad (11 §2.1). Tests never read the real date.
export const T0 = new Date('2026-11-02T12:00:00Z')

// Only Date is faked: user-event and MSW keep real timers.
export function pinDate(at = T0) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(at)
}

// Date and timers faked, for retries, countdowns and the 3 s notice. Fake time also runs with real
// time (shouldAdvanceTime), so TanStack Query's setTimeout(0) scheduling still fires; jump ahead with advance(ms).
// Pair with renderApp(path, { userOptions: { advanceTimers: vi.advanceTimersByTime } }).
export function pinTimers(at = T0) {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'], shouldAdvanceTime: true })
  vi.setSystemTime(at)
  return { advance: (ms) => vi.advanceTimersByTimeAsync(ms) }
}

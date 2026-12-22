import { vi } from 'vitest'

// setup.js's matchMedia mock matches no query, so motion counts as reduced by default.
// This one reports no reduced-motion preference, as a browser does unless the user asks for less motion.
export function allowMotion() {
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches: query === '(prefers-reduced-motion: no-preference)',
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }))
}

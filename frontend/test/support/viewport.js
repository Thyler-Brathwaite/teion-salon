import { vi } from 'vitest'

// matchMedia answers for a given screen width; reduced motion stays the default (setup.js).
// Components that listen for 'change' hear every width switch, as on a rotated tablet.
const listeners = new Set()
let width = 390

function install() {
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    get matches() {
      const min = /min-width:\s*(\d+)px/.exec(query)
      return min ? Number(min[1]) <= width : false
    },
    media: query,
    onchange: null,
    addEventListener: (_, fn) => listeners.add(fn),
    removeEventListener: (_, fn) => listeners.delete(fn),
    addListener: (fn) => listeners.add(fn),
    removeListener: (fn) => listeners.delete(fn),
    dispatchEvent: vi.fn(),
  }))
}

export function setWidth(px) {
  width = px
  install()
  listeners.forEach((fn) => fn())
}

export const setWide = () => setWidth(1440)
export const setPhone = () => setWidth(390)

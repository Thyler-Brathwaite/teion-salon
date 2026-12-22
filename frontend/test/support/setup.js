import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest'
import { setTestSession } from './fakeSession.jsx'
import { apiCalls, requests, server } from './server.js'

beforeAll(async () => {
  server.listen({ onUnhandledRequest: 'error' })
  // Load the lazy booking chunk (React Aria) before any test, so no wait inside a test pays for it
  await import('../../src/features/booking/BookingPage.jsx')
})

// The lazy booking chunk (React Aria) can take several seconds to load cold when 40 files run in parallel (F4 Tasks 3 and 5).
configure({ asyncUtilTimeout: 5000 })

// jsdom has no layout observers; the landing page's masonry and animations need them.
class NoopObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return []
  }
}
globalThis.ResizeObserver ??= NoopObserver
globalThis.IntersectionObserver ??= NoopObserver

Element.prototype.scrollIntoView ??= function scrollIntoView() {}
window.scrollTo = () => {}

// jsdom has no showModal/close on <dialog>: toggle `open`, fire `close`, and close on Escape.
HTMLDialogElement.prototype.showModal = function showModal() {
  this.setAttribute('open', '')
}
HTMLDialogElement.prototype.close = function close() {
  if (!this.hasAttribute('open')) return
  this.removeAttribute('open')
  this.dispatchEvent(new Event('close'))
}
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return
  const open = [...document.querySelectorAll('dialog[open]')].pop()
  if (!open) return
  const cancel = new Event('cancel', { cancelable: true })
  open.dispatchEvent(cancel)
  if (!cancel.defaultPrevented) open.close()
})

beforeEach(() => {
  requests.length = 0
  apiCalls.length = 0
  // Phone-width screen, no reduced-motion preference.
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }))
})

afterEach(() => {
  cleanup()
  server.resetHandlers()
  requests.length = 0
  apiCalls.length = 0
  sessionStorage.clear()
  setTestSession()
})

afterAll(() => server.close())

// C9 (01 §3.26, OD-31): weighted scrolling with Lenis, desktop only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const made = vi.hoisted(() => [])
vi.mock('lenis', () => ({
  default: class FakeLenis {
    constructor(options) {
      this.options = options
      this.scrollTo = vi.fn()
      this.resize = vi.fn()
      this.destroy = vi.fn()
      made.push(this)
    }
  },
}))

const media = (matches) => {
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches: matches.includes(query),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))
}
const DESKTOP = ['(pointer: fine)', '(prefers-reduced-motion: no-preference)']

let mod
beforeEach(async () => {
  made.length = 0
  vi.resetModules()
  mod = await import('../../src/lib/smoothScroll.js')
})
afterEach(() => mod.stopSmoothScroll())

describe('weighted scrolling (C9)', () => {
  it('is on by default (the one-line switch in OD-31)', () => {
    expect(mod.SMOOTH_SCROLL_ENABLED).toBe(true)
  })

  it('starts with a fine pointer and no reduced-motion preference', async () => {
    media(DESKTOP)
    await mod.startSmoothScroll()
    expect(made).toHaveLength(1)
    expect(made[0].options).toMatchObject({ lerp: 0.12, autoRaf: true })
    expect(mod.isSmoothScrolling()).toBe(true)
  })

  it('leaves a dialog to scroll by itself', async () => {
    media(DESKTOP)
    await mod.startSmoothScroll()
    const dialog = document.createElement('dialog')
    const inside = document.createElement('p')
    dialog.append(inside)
    expect(made[0].options.prevent(inside)).toBe(true)
    expect(made[0].options.prevent(document.createElement('p'))).toBe(false)
  })

  it.each([
    ['a touch screen', ['(prefers-reduced-motion: no-preference)']],
    ['reduced motion', ['(pointer: fine)']],
  ])('does not start on %s', async (_, matches) => {
    media(matches)
    await mod.startSmoothScroll()
    expect(made).toHaveLength(0)
    expect(mod.isSmoothScrolling()).toBe(false)
  })

  it('starts only once', async () => {
    media(DESKTOP)
    await mod.startSmoothScroll()
    await mod.startSmoothScroll()
    expect(made).toHaveLength(1)
  })
})

describe('scrollToSection (C9)', () => {
  it('glides with Lenis when it runs, re-measured, from where the page was', async () => {
    media(DESKTOP)
    await mod.startSmoothScroll()
    const el = document.createElement('section')
    mod.scrollToSection(el, { from: 420 })
    expect(made[0].scrollTo).toHaveBeenNthCalledWith(1, 420, { immediate: true, force: true })
    expect(made[0].scrollTo).toHaveBeenNthCalledWith(2, el, expect.objectContaining({ offset: expect.any(Number) }))
    // re-measured first: the page may have just grown (the landing after /consultation)
    expect(made[0].resize.mock.invocationCallOrder[0]).toBeLessThan(made[0].scrollTo.mock.invocationCallOrder[0])
  })

  it("uses the browser's smooth scroll when Lenis isn't running", () => {
    media([])
    const el = document.createElement('section')
    el.scrollIntoView = vi.fn()
    mod.scrollToSection(el)
    expect(el.scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'smooth' })
  })
})

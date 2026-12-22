import { render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import useReveal from '../../src/lib/useReveal.js'
import { allowMotion } from '../support/motion.js'

// Records what the hook asks of IntersectionObserver; `fire` plays the browser's part.
class StubObserver {
  static instances = []

  constructor(callback, options) {
    this.callback = callback
    this.options = options
    this.targets = []
    this.disconnect = vi.fn()
    StubObserver.instances.push(this)
  }

  observe(el) {
    this.targets.push(el)
  }

  unobserve() {}

  takeRecords() {
    return []
  }

  fire(isIntersecting) {
    this.callback(this.targets.map((target) => ({ target, isIntersecting })), this)
  }
}

function Section({ label = 'About' }) {
  const ref = useReveal()
  return (
    <section ref={ref} data-testid="section">
      {label}
    </section>
  )
}

describe('useReveal (09 §14, F2 Task 11)', () => {
  const original = globalThis.IntersectionObserver

  beforeEach(() => {
    StubObserver.instances = []
    globalThis.IntersectionObserver = StubObserver
  })

  afterEach(() => {
    globalThis.IntersectionObserver = original
  })

  it('with motion allowed, holds the section back until it is seen, then plays it once and stops watching', () => {
    allowMotion()
    const { getByTestId } = render(<Section />)
    const section = getByTestId('section')
    expect(section).toHaveAttribute('data-reveal', 'pending')
    expect(StubObserver.instances).toHaveLength(1)
    const observer = StubObserver.instances[0]
    expect(observer.targets).toEqual([section])

    observer.fire(false)
    expect(section).toHaveAttribute('data-reveal', 'pending')
    observer.fire(true)
    expect(section).toHaveAttribute('data-reveal', 'seen')
    expect(observer.disconnect).toHaveBeenCalled()

    observer.fire(false) // scrolled away again: it stays seen, so it never replays
    expect(section).toHaveAttribute('data-reveal', 'seen')
  })

  // C5 (01 §3.26): the ref sits on the part that moves, and it plays once that part's top is 75 % down the
  // screen, so the reader sees it happen (it used to fire from the section's top edge, often off-screen)
  it('counts the moving part as seen once its top reaches 75 % of the way down the screen (C5)', () => {
    allowMotion()
    render(<Section />)
    expect(StubObserver.instances[0].options).toEqual({ threshold: 0, rootMargin: '0px 0px -25% 0px' })
  })

  it('a re-render never hides a seen section again or starts a second observer', () => {
    allowMotion()
    const { getByTestId, rerender } = render(<Section label="About" />)
    StubObserver.instances[0].fire(true)
    rerender(<Section label="About us" />)
    expect(getByTestId('section')).toHaveAttribute('data-reveal', 'seen')
    expect(StubObserver.instances).toHaveLength(1)
  })

  it('stops watching when the section unmounts', () => {
    allowMotion()
    const { unmount } = render(<Section />)
    unmount()
    expect(StubObserver.instances[0].disconnect).toHaveBeenCalled()
  })

  it('with reduced motion, marks nothing and watches nothing', () => {
    const { getByTestId } = render(<Section />)
    expect(getByTestId('section')).not.toHaveAttribute('data-reveal')
    expect(StubObserver.instances).toHaveLength(0)
  })

  it('without IntersectionObserver, marks nothing, so nothing is ever hidden (Ruling N)', () => {
    allowMotion()
    delete globalThis.IntersectionObserver
    const { getByTestId } = render(<Section />)
    expect(getByTestId('section')).not.toHaveAttribute('data-reveal')
  })
})

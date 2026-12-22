// F7.0 (F70-C, FE-PERF-03): the photos far down the landing page wait until their section is near the screen.
import { act, render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import useNearScreen from '../../src/lib/useNearScreen.js'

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

const seen = []
function Probe() {
  const ref = useRef(null)
  const near = useNearScreen(ref)
  seen.push(near)
  return <section ref={ref} data-near={String(near)} />
}

describe('useNearScreen', () => {
  const original = window.IntersectionObserver
  beforeEach(() => {
    seen.length = 0
    StubObserver.instances = []
  })
  afterEach(() => {
    window.IntersectionObserver = original
  })

  it('is false until the section is within 800 px, then true for good', () => {
    window.IntersectionObserver = StubObserver
    const { container } = render(<Probe />)
    const section = container.querySelector('section')
    expect(section).toHaveAttribute('data-near', 'false')
    const [observer] = StubObserver.instances
    expect(observer.options).toMatchObject({ rootMargin: '800px 0px' })
    expect(observer.targets).toEqual([section])
    act(() => observer.fire(false))
    expect(section).toHaveAttribute('data-near', 'false')
    act(() => observer.fire(true))
    expect(section).toHaveAttribute('data-near', 'true')
    expect(observer.disconnect).toHaveBeenCalled()
    act(() => observer.fire(false))
    expect(section).toHaveAttribute('data-near', 'true')
  })

  it('FE-PERF-03b: without IntersectionObserver the photo shows at once', () => {
    delete window.IntersectionObserver
    render(<Probe />)
    expect(seen[0]).toBe(true)
  })
})

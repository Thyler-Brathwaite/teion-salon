// Direction B (OD-32): the sideways gallery wall slides by exactly how much wider it is than its stage's
// content box; useWallOverflow writes that, in px, to the scene's --wall-overflow and keeps it current.
import { render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import useWallOverflow from '../../src/lib/useWallOverflow.js'

let observers
class FakeResizeObserver {
  constructor(cb) {
    this.cb = cb
    this.targets = []
    observers.push(this)
  }
  observe(el) {
    this.targets.push(el)
  }
  disconnect() {
    this.targets = []
  }
}

function Scene() {
  const scene = useRef(null)
  const stage = useRef(null)
  const wall = useRef(null)
  useWallOverflow(scene, stage, wall)
  return (
    <div ref={scene} data-testid="scene">
      <div ref={stage} style={{ paddingLeft: '40px', paddingRight: '40px' }}>
        <div ref={wall} />
      </div>
    </div>
  )
}

const size = (el, prop, value) => Object.defineProperty(el, prop, { configurable: true, value })

describe('useWallOverflow', () => {
  const original = globalThis.ResizeObserver
  beforeEach(() => {
    observers = []
    globalThis.ResizeObserver = FakeResizeObserver
  })
  afterEach(() => {
    globalThis.ResizeObserver = original
  })

  function setUp(wallWidth) {
    const { getByTestId, unmount } = render(<Scene />)
    const scene = getByTestId('scene')
    const stage = scene.firstElementChild
    const wall = stage.firstElementChild
    size(stage, 'clientWidth', 1440)
    size(wall, 'offsetWidth', wallWidth)
    return { scene, stage, wall, unmount }
  }

  it('sets the overflow past the stage content box, and re-measures on resize', () => {
    const { scene, wall } = setUp(3000)
    observers.forEach((o) => o.cb([]))
    expect(scene.style.getPropertyValue('--wall-overflow')).toBe('1640px')
    size(wall, 'offsetWidth', 1000)
    observers.forEach((o) => o.cb([]))
    expect(scene.style.getPropertyValue('--wall-overflow')).toBe('0px')
  })

  it('watches both the stage and the wall', () => {
    const { stage, wall } = setUp(3000)
    const watched = observers.flatMap((o) => o.targets)
    expect(watched).toContain(stage)
    expect(watched).toContain(wall)
  })

  it('stops watching on unmount', () => {
    const { unmount } = setUp(3000)
    unmount()
    expect(observers.flatMap((o) => o.targets)).toEqual([])
  })

  it('does nothing without ResizeObserver', () => {
    globalThis.ResizeObserver = undefined
    const { scene } = setUp(3000)
    expect(scene.style.getPropertyValue('--wall-overflow')).toBe('')
  })
})

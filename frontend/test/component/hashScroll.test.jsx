import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Link, MemoryRouter, Route, RouterProvider, Routes, createMemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import useHashScroll from '../../src/lib/useHashScroll.js'
import { allowMotion } from '../support/motion.js'

// Whether the page was reached by a followed link (routeFocus.js), set per test.
const route = vi.hoisted(() => ({ followed: false }))
vi.mock('../../src/lib/routeFocus.js', () => ({ hasNavigated: () => route.followed, markNavigated: () => {} }))

function Page() {
  useHashScroll()
  const navigate = useNavigate()
  const { pathname, hash } = useLocation()
  return (
    <>
      <Link to="/#services">Go to services</Link>
      <button type="button" onClick={() => navigate(-1)}>Back</button>
      <output>{pathname + hash}</output>
      <section id="services">Services</section>
    </>
  )
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()))

let scroll
let scrollTo
let fontsLoaded
const original = Object.getOwnPropertyDescriptor(document, 'fonts')
const originalScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY')

// Where the page was scrolled to before the navigation.
const scrolledTo = (y) => Object.defineProperty(window, 'scrollY', { configurable: true, value: y })

beforeEach(() => {
  scroll = vi.fn()
  Element.prototype.scrollIntoView = scroll
  scrollTo = vi.spyOn(window, 'scrollTo')
  const ready = new Promise((r) => {
    fontsLoaded = r
  })
  Object.defineProperty(document, 'fonts', { configurable: true, value: { ready } })
})

afterEach(() => {
  route.followed = false
  delete Element.prototype.scrollIntoView
  scrollTo.mockRestore()
  if (originalScrollY) Object.defineProperty(window, 'scrollY', originalScrollY)
  else delete window.scrollY
  if (original) Object.defineProperty(document, 'fonts', original)
  else delete document.fonts
})

const open = async () => {
  render(
    <MemoryRouter initialEntries={['/#services']}>
      <Page />
    </MemoryRouter>,
  )
  await waitFor(() => expect(scroll).toHaveBeenCalledTimes(1))
}

// Another page, with a link to the landing's section.
function Away() {
  const navigate = useNavigate()
  return (
    <>
      <Link to="/#services">Services</Link>
      <button type="button" onClick={() => navigate(-1)}>Back</button>
    </>
  )
}

// Follows a link from another page to /#services: a PUSH that mounts the page.
const arrive = async () => {
  render(
    <MemoryRouter initialEntries={['/consultation']}>
      <Routes>
        <Route path="/" element={<Page />} />
        <Route path="/consultation" element={<Away />} />
      </Routes>
    </MemoryRouter>,
  )
  fireEvent.click(screen.getByRole('link', { name: 'Services' }))
  await waitFor(() => expect(scroll).toHaveBeenCalledTimes(1))
}

describe('useHashScroll: the late re-scroll (FE-A11Y-02b)', () => {
  it('scrolls again once the fonts have loaded', async () => {
    await open()
    fontsLoaded()
    await waitFor(() => expect(scroll).toHaveBeenCalledTimes(2))
  })

  for (const [type, init] of [
    ['wheel', {}],
    ['touchstart', {}],
    ['keydown', { key: 'ArrowDown' }],
  ]) {
    it(`does not scroll again after the user's ${type}`, async () => {
      await open()
      window.dispatchEvent(type === 'keydown' ? new KeyboardEvent(type, init) : new Event(type))
      fontsLoaded()
      await nextFrame()
      await nextFrame()
      expect(scroll).toHaveBeenCalledTimes(1)
    })
  }
})

describe('useHashScroll: the glide (FE-MOTION-09)', () => {
  const glides = () => scroll.mock.calls.every(([options]) => options?.behavior === 'smooth' && options?.block === 'start')

  it('after a followed link it glides to the section when motion is allowed, and so does the late re-scroll', async () => {
    route.followed = true
    allowMotion()
    await arrive()
    expect(glides()).toBe(true)
    const before = scroll.mock.calls.length
    fontsLoaded()
    await waitFor(() => expect(scroll.mock.calls.length).toBeGreaterThan(before))
    expect(glides()).toBe(true)
  })

  // React Router's <ScrollRestoration> jumps to the hash in its layout effect, before any glide could start;
  // so the page is put back where it was first, and the glide starts from there.
  it('on the same page, it puts the page back where the reader was, then glides from there', async () => {
    route.followed = true
    allowMotion()
    render(
      <MemoryRouter initialEntries={['/']}>
        <Page />
      </MemoryRouter>,
    )
    scrolledTo(420)
    fireEvent.click(screen.getByRole('link', { name: 'Go to services' }))
    await waitFor(() => expect(scroll).toHaveBeenCalled())
    expect(scrollTo).toHaveBeenCalledWith(0, 420)
    expect(scrollTo.mock.invocationCallOrder[0]).toBeLessThan(scroll.mock.invocationCallOrder[0])
    expect(glides()).toBe(true)
  })

  it('arriving from another page, it glides from the top, not from where the last page was scrolled', async () => {
    route.followed = true
    allowMotion()
    scrolledTo(900)
    await arrive()
    expect(scrollTo).toHaveBeenCalledWith(0, 0)
    expect(scrollTo.mock.invocationCallOrder[0]).toBeLessThan(scroll.mock.invocationCallOrder[0])
  })

  // Back or Forward: <ScrollRestoration> puts the reader back where they were; scrolling to the section,
  // with or without a glide, would throw that place away (final review, Important 1). The landing
  // remounts on the way back, as it does in the app.
  for (const motion of ['allowed', 'reduced']) {
    it(`Back or Forward to a section leaves the scroll to the router, with motion ${motion}`, async () => {
      route.followed = true
      if (motion === 'allowed') allowMotion()
      render(
        <MemoryRouter initialEntries={['/#services', '/consultation']} initialIndex={1}>
          <Routes>
            <Route path="/" element={<Page />} />
            <Route path="/consultation" element={<Away />} />
          </Routes>
        </MemoryRouter>,
      )
      fireEvent.click(screen.getByRole('button', { name: 'Back' }))
      expect(await screen.findByText('/#services')).toBeInTheDocument()
      fontsLoaded()
      for (let i = 0; i < 4; i++) await nextFrame()
      expect(scroll).not.toHaveBeenCalled()
      expect(scrollTo).not.toHaveBeenCalled()
    })
  }

  // Bug 1 (2026-11-06): on the dev server React mounts the page a second time (StrictMode) a few ms after the
  // glide has begun. That second mount, on the same location, put the page back at the top mid-glide, and the
  // page stayed on the hero. A remount on the same location must leave the glide alone.
  it('a second mount on the same location does not reset the page mid-glide', async () => {
    route.followed = true
    allowMotion()
    const router = createMemoryRouter(
      [
        { path: '/', element: <Page /> },
        { path: '/consultation', element: <Away /> },
      ],
      { initialEntries: ['/consultation'] },
    )
    const first = render(<RouterProvider router={router} />)
    fireEvent.click(screen.getByRole('link', { name: 'Services' }))
    await waitFor(() => expect(scroll).toHaveBeenCalled())
    await nextFrame()
    first.unmount()
    render(<RouterProvider router={router} />)
    for (let i = 0; i < 3; i++) await nextFrame()
    expect(scrollTo.mock.calls.filter(([x, y]) => x === 0 && y === 0)).toHaveLength(1)
  })

  it('on the first load it jumps straight to the section, even with motion allowed', async () => {
    allowMotion()
    await open()
    expect(scroll.mock.lastCall[0]).not.toHaveProperty('behavior', 'smooth')
    expect(scrollTo).not.toHaveBeenCalled()
  })

  it('with reduced motion a followed link jumps', async () => {
    route.followed = true
    await arrive()
    expect(scroll.mock.lastCall[0]).not.toHaveProperty('behavior', 'smooth')
    expect(scrollTo).not.toHaveBeenCalled()
  })
})

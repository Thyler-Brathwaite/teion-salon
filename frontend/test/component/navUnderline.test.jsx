// B3: the bar's underline follows the section on screen (01 §3.26).
import { act, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderApp } from '../support/renderApp.jsx'

// Each section's top, as the page is scrolled; the line sits 35 % down a 1000 px screen (350 px).
let tops
beforeEach(() => {
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1000 })
  tops = {}
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function rect() {
    const top = tops[this.id]
    return top === undefined
      ? { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0 }
      : { top, bottom: top + 900, left: 0, right: 1000, width: 1000, height: 900, x: 0, y: top }
  })
})
afterEach(() => vi.restoreAllMocks())

const nav = () => within(screen.getByRole('navigation', { name: 'Main' }))
const current = () => nav().getAllByRole('link').filter((a) => a.hasAttribute('aria-current')).map((a) => [a.textContent, a.getAttribute('aria-current')])

async function scrollTo(positions) {
  tops = positions
  await act(async () => {
    window.dispatchEvent(new Event('scroll'))
    await new Promise((r) => requestAnimationFrame(r))
  })
}

describe('the section underline (B3)', () => {
  it('marks the section that has crossed the line, and only that one', async () => {
    renderApp('/')
    await screen.findByRole('navigation', { name: 'Main' })
    await scrollTo({ about: -1200, services: 100, gallery: 1400, contact: 3000 })
    await waitFor(() => expect(current()).toEqual([['Services', 'location']]))
    await scrollTo({ about: -3000, services: -1800, gallery: 300, contact: 1200 })
    await waitFor(() => expect(current()).toEqual([['Our work', 'location']]))
  })

  it('a section between two linked ones keeps the one above it (Meet Teion stays with Services)', async () => {
    renderApp('/')
    await screen.findByRole('navigation', { name: 'Main' })
    await scrollTo({ about: -2000, services: -900, gallery: 700, contact: 2500 })
    await waitFor(() => expect(current()).toEqual([['Services', 'location']]))
  })

  it('on the hero nothing is marked', async () => {
    renderApp('/')
    await screen.findByRole('navigation', { name: 'Main' })
    await scrollTo({ about: 600, services: 1500, gallery: 3000, contact: 5000 })
    await waitFor(() => expect(current()).toEqual([]))
  })

  it('on /consultation, Consultation is the current page', async () => {
    renderApp('/consultation')
    await screen.findByRole('navigation', { name: 'Main' })
    await waitFor(() => expect(current()).toEqual([['Consultation', 'page']]))
  })

  it('the bar has one decorative indicator, hidden from screen readers', async () => {
    renderApp('/')
    const n = await screen.findByRole('navigation', { name: 'Main' })
    const bars = n.querySelectorAll('.navbar-indicator')
    expect(bars).toHaveLength(1)
    expect(bars[0]).toHaveAttribute('aria-hidden', 'true')
  })
})

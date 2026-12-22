// F4 Task 8: the app-wide connection notices (FE-ERR-03, FE-ERR-04; F4-M).
import { act, screen, waitFor } from '@testing-library/react'
import { delay, http, HttpResponse } from 'msw'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { pinTimers } from '../support/clock.js'
import { servicesFixture } from '../support/fixtures/services.js'
import { renderApp } from '../support/renderApp.jsx'
import { API, server } from '../support/server.js'

const OFFLINE = "You're offline. Changes won't be saved until you're back online."
const WAKING = 'Waking up the booking system…'

function setOnline(value) {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => value })
  act(() => {
    window.dispatchEvent(new Event(value ? 'online' : 'offline'))
  })
}

afterEach(() => {
  setOnline(true)
  vi.useRealTimers()
})

describe('connection notices', () => {
  it('FE-ERR-03: going offline shows the banner; coming back clears it', async () => {
    renderApp('/privacy')
    await screen.findByRole('heading', { level: 1, name: 'Privacy' })
    expect(screen.queryByText(OFFLINE)).toBeNull()
    setOnline(false)
    expect(await screen.findByText(OFFLINE)).toBeVisible()
    setOnline(true)
    await waitFor(() => expect(screen.queryByText(OFFLINE)).toBeNull())
  })

  it('FE-ERR-03: a page opened offline says so at once', async () => {
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => false })
    renderApp('/privacy')
    expect(await screen.findByText(OFFLINE)).toBeVisible()
  })

  it('FE-ERR-04: a request pending for 3 s says the system is waking up, until it answers', async () => {
    const clock = pinTimers()
    server.use(
      http.get(`${API}/services`, async () => {
        await delay(5000)
        return HttpResponse.json(servicesFixture())
      }),
    )
    renderApp('/consultation')
    await screen.findByRole('heading', { level: 1 })
    await clock.advance(2500)
    expect(screen.queryByText(WAKING)).toBeNull()
    await clock.advance(700)
    expect(await screen.findByText(WAKING)).toBeVisible()
    await clock.advance(2500)
    await waitFor(() => expect(screen.queryByText(WAKING)).toBeNull())
  })

  it('FE-ERR-04: quick answers never show it', async () => {
    renderApp('/consultation')
    expect(await screen.findByText(/30 minutes · Free/)).toBeVisible()
    expect(screen.queryByText(WAKING)).toBeNull()
  })
})

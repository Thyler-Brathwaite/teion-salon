import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import { meFixture } from '../support/fixtures/me.js'
import { setTestSession, testSession } from '../support/fakeSession.jsx'
import { renderApp } from '../support/renderApp.jsx'
import { API, requests, server } from '../support/server.js'

const counter = vi.hoisted(() => ({ adminLoads: 0 }))
vi.mock('../../src/features/admin/AdminShell.jsx', () => {
  counter.adminLoads++
  return { default: () => <h1>Dashboard</h1> }
})

const signedIn = () => setTestSession({ user: { id: 'user_ret' } })

describe('route guards', () => {
  it('FE-AUTH-02: signed out is sent to sign-in with the way back', async () => {
    const { router } = renderApp('/book?service=X')
    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'))
    expect(router.state.location.search).toBe('?redirect_url=%2Fbook%3Fservice%3DX')
  })

  it('FE-AUTH-03: signing in returns to the page asked for', async () => {
    const { router, user } = renderApp('/book?service=X')
    await user.click(await screen.findByRole('button', { name: 'Continue as test user' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Choose a service' })).toBeVisible()
    expect(router.state.location.pathname).toBe('/book')
    expect(router.state.location.search).toBe('?service=X')
  })

  it('FE-AUTH-05: while the session loads, show a skeleton and make no calls', async () => {
    setTestSession({ isLoaded: false })
    renderApp('/book')
    expect(await screen.findByRole('status', { name: 'Loading' })).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Choose a service' })).not.toBeInTheDocument()
    await new Promise((r) => setTimeout(r, 0))
    expect(requests).toEqual([])
  })

  it('FE-AUTH-06: a non-owner never loads the admin code', async () => {
    signedIn()
    renderApp('/admin')
    expect(await screen.findByText("You don't have access to this page.")).toBeVisible()
    expect(counter.adminLoads).toBe(0)
    expect(requests).toEqual([{ method: 'GET', path: '/api/v1/me' }])
  })

  it('FE-AUTH-07: the owner reaches the dashboard and sees its link', async () => {
    signedIn()
    server.use(http.get(`${API}/me`, () => HttpResponse.json(meFixture({ isOwner: true }))))
    const first = renderApp('/admin')
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeVisible()
    expect(counter.adminLoads).toBeGreaterThan(0)
    first.router.dispose()
  })

  it('FE-AUTH-07: the owner sees Dashboard in the header', async () => {
    signedIn()
    server.use(http.get(`${API}/me`, () => HttpResponse.json(meFixture({ isOwner: true }))))
    const { user } = renderApp('/')
    await user.click(await within(await screen.findByRole('banner')).findByRole('button', { name: 'Account' }))
    const link = await within(screen.getByRole('banner')).findByRole('link', { name: 'Dashboard' })
    expect(link).toHaveAttribute('href', '/admin')
  })

  it('FE-AUTH-07: a non-owner sees My appointments but not Dashboard', async () => {
    signedIn()
    const { user } = renderApp('/')
    const header = await screen.findByRole('banner')
    await user.click(await within(header).findByRole('button', { name: 'Account' }))
    expect(await within(header).findByRole('link', { name: 'My appointments' })).toBeVisible()
    await waitFor(() => expect(requests.length).toBeGreaterThan(0))
    await new Promise((r) => setTimeout(r, 20))
    expect(within(header).queryByRole('link', { name: 'Dashboard' })).not.toBeInTheDocument()
  })

  it('FE-AUTH-08: an expired session goes back to sign-in and returns afterwards', async () => {
    signedIn()
    server.use(http.get(`${API}/me`, () => HttpResponse.json({ error: { code: 'UNAUTHENTICATED' } }, { status: 401 })))
    const { router, user } = renderApp('/book?service=X')
    expect(await screen.findByRole('alert')).toHaveTextContent('Please sign in again to continue.')
    expect(router.state.location.pathname).toBe('/sign-in')
    const params = new URLSearchParams(router.state.location.search)
    expect(params.get('redirect_url')).toBe('/book?service=X')
    expect(params.get('reason')).toBe('expired')
    expect(testSession.signOutCalls).toBe(1)
    // This server answers 401 every time, so the app leaves /book again at once; record where it went.
    const visited = []
    router.subscribe((state) => visited.push(state.location.pathname + state.location.search))
    await user.click(screen.getByRole('button', { name: 'Continue as test user' }))
    expect(visited[0]).toBe('/book?service=X')
  })
})

// F7.0 (F70-D): the guard asks for Clerk, so every signed-in page loads it (FE-AUTH-LAZY-07)
describe("the guard asks for Clerk (F7.0)", () => {
  for (const path of ["/book", "/apply", "/account/appointments", "/admin"]) {
    it(path, async () => {
      setTestSession({ isLoaded: false, isIdle: true })
      renderApp(path)
      await waitFor(() => expect(testSession.wakeCalls).toBeGreaterThanOrEqual(1))
    })
  }
  it("the landing page does not", async () => {
    setTestSession({ isLoaded: false, isIdle: true })
    renderApp("/")
    await screen.findAllByRole("heading", { level: 1 })
    expect(testSession.wakeCalls).toBe(0)
  })
})

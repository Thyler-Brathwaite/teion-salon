// F7a Task 2: the admin shell and navigation (FE-ADM-01, FE-ADM-27; F7A-A..C).
import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'
import { meFixture } from '../support/fixtures/me.js'
import { setTestSession, testSession } from '../support/fakeSession.jsx'
import { renderApp } from '../support/renderApp.jsx'
import { API, server } from '../support/server.js'
import { setPhone, setWidth, setWide } from '../support/viewport.js'

const asOwner = () => {
  setTestSession({ user: { id: 'user_owner' } })
  server.use(http.get(`${API}/me`, () => HttpResponse.json(meFixture({ isOwner: true }))))
}
const adminNav = () => screen.getByRole('navigation', { name: 'Admin' })
const SECTIONS = ['Today', 'Appointments', 'Clients', 'Standby', 'Schedule', 'Services', 'Activity', 'Problems']

describe('FE-ADM-01: only the owner', () => {
  it('a signed-in client sees the access page', async () => {
    setTestSession({ user: { id: 'user_ret' } })
    renderApp('/admin')
    expect(await screen.findByText("You don't have access to this page.")).toBeVisible()
  })

  it('a 403 from an admin call shows the access page', async () => {
    asOwner()
    server.use(http.get(`${API}/admin/summary`, () => HttpResponse.json({ error: { code: 'FORBIDDEN' } }, { status: 403 })))
    renderApp('/admin')
    expect(await screen.findByRole('heading', { name: 'No access' })).toBeVisible()
    expect(screen.getByText("You don't have access to this page.")).toBeVisible()
  })
})

describe('FE-ADM-27: shell and navigation', () => {
  beforeEach(asOwner)

  it('from 1024 px: a sidebar with every section, the current one marked, the waiting count, View site', async () => {
    setWide()
    renderApp('/admin')
    expect(await screen.findByRole('heading', { level: 1, name: /^Today/ })).toBeVisible()
    const nav = adminNav()
    expect(within(nav).getAllByRole('link').map((a) => a.querySelector('.adm-nav-label').textContent)).toEqual(SECTIONS)
    expect(within(nav).getByRole('link', { name: /^Today/ })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('link', { name: /^Appointments/ })).not.toHaveAttribute('aria-current')
    expect(await within(nav).findByRole('link', { name: /^Clients\W+1 waiting\s*for approval$/ })).toHaveAttribute('href', '/admin/clients')
    expect(screen.getByRole('link', { name: 'View site' })).toHaveAttribute('href', '/')
    expect(screen.queryByRole('button', { name: 'Menu' })).not.toBeInTheDocument()
  })

  it('Sign out ends the session and goes to the site', async () => {
    setWide()
    const { router, user } = renderApp('/admin')
    await user.click(await screen.findByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(testSession.signOutCalls).toBe(1))
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
  })

  it('FE-SHELL-04b: Sign out leaves the dashboard first, so its guard never shows the sign-in form', async () => {
    setWide()
    const { router, user } = renderApp('/admin')
    const button = await screen.findByRole('button', { name: 'Sign out' })
    const seen = []
    router.subscribe((s) => seen.push([s.location.pathname, testSession.signOutCalls]))
    await user.click(button)
    await waitFor(() => expect(testSession.signOutCalls).toBe(1))
    expect(seen.find(([path]) => path === '/')).toEqual(['/', 0])
    expect(seen.map(([path]) => path)).not.toContain('/sign-in')
  })

  it('768–1023 px: a top bar whose Menu shows the same sections', async () => {
    setWidth(900)
    const { user } = renderApp('/admin/appointments')
    const menu = await screen.findByRole('button', { name: 'Menu' })
    expect(menu).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('navigation', { name: 'Admin' })).not.toBeInTheDocument()
    await user.click(menu)
    expect(menu).toHaveAttribute('aria-expanded', 'true')
    expect(within(adminNav()).getByRole('link', { name: /^Appointments/ })).toHaveAttribute('aria-current', 'page')
    await user.click(within(adminNav()).getByRole('link', { name: /^Today/ }))
    expect(await screen.findByRole('heading', { level: 1, name: /^Today/ })).toBeVisible()
    expect(screen.queryByRole('navigation', { name: 'Admin' })).not.toBeInTheDocument()
  })

  it('below 768 px: a bottom bar (Today, Appointments, Clients, More), More holds the rest', async () => {
    setPhone()
    const { user } = renderApp('/admin')
    await screen.findByRole('heading', { level: 1, name: /^Today/ })
    const bar = adminNav()
    expect(within(bar).getAllByRole('link').map((a) => a.querySelector('.adm-nav-label').textContent)).toEqual(['Today', 'Appointments', 'Clients'])
    await user.click(within(bar).getByRole('button', { name: 'More' }))
    const more = screen.getByRole('navigation', { name: 'More' })
    for (const name of ['Standby', 'Schedule', 'Services', 'Activity', 'View site']) expect(within(more).getByRole('link', { name })).toBeVisible()
    expect(within(more).getByRole('button', { name: 'Sign out' })).toBeVisible()
  })

  it('every section is built: Services shows its list, current in the nav (pricing part 2)', async () => {
    setWide()
    renderApp('/admin/services')
    expect(await screen.findByRole('heading', { level: 1, name: 'Services' })).toBeVisible()
    expect(screen.queryByText('This part of the dashboard arrives in the next update.')).toBeNull()
    expect(within(adminNav()).getByRole('link', { name: /^Services/ })).toHaveAttribute('aria-current', 'page')
  })

  it('an unknown admin path says so inside the shell', async () => {
    setWide()
    renderApp('/admin/nope')
    expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible()
    expect(adminNav()).toBeVisible()
  })
})

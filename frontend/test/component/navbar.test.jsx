import { act, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderApp } from '../support/renderApp.jsx'
import { elementsWithBadClickHandler } from '../support/clickHandlers.js'

import { http, HttpResponse } from 'msw'
import { setTestSession } from '../support/fakeSession.jsx'
import { meFixture } from '../support/fixtures/me.js'
import { API, server } from '../support/server.js'

// The bar's links (B4: no Home, the logo is home; the gallery is "Our work")
const LINKS = [
  ['About us', '/#about'],
  ['Services', '/#services'],
  ['Our work', '/#gallery'],
  ['Consultation', '/consultation'],
  ['Contact', '/#contact'],
]
// The menu sheet keeps Home first
const MENU_LINKS = [['Home', '/'], ...LINKS]

describe('header', () => {
  it('FE-A11Y-02: every nav item is a link with an href', async () => {
    renderApp('/nope')
    const nav = within(await screen.findByRole('navigation', { name: 'Main' }))
    expect(nav.getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual(LINKS)
    expect(nav.queryByRole('link', { name: 'Home' })).toBeNull()
    const header = screen.getByRole('banner')
    expect(within(header).getByRole('link', { name: 'Book now' })).toHaveAttribute('href', '/book')
    expect(within(header).getByRole('link', { name: "Teion's Salon, home" })).toHaveAttribute('href', '/')
  })

  it('has no div with a click handler in the header', async () => {
    renderApp('/nope')
    const header = await screen.findByRole('banner')
    const bad = elementsWithBadClickHandler(header)
    expect(header.querySelector('a[href], button')).not.toBeNull()
    expect(bad).toHaveLength(0)
  })
})

describe('mobile menu', () => {
  async function open() {
    const ctx = renderApp('/nope')
    const button = await screen.findByRole('button', { name: 'Menu' })
    expect(button).toHaveAttribute('aria-haspopup', 'dialog')
    expect(button).toHaveAttribute('aria-expanded', 'false')
    await ctx.user.click(button)
    return { ...ctx, button }
  }

  it('opens a dialog listing every link, Book now and Sign in', async () => {
    const { button } = await open()
    const dialog = await screen.findByRole('dialog', { name: 'Menu' })
    expect(button).toHaveAttribute('aria-expanded', 'true')
    const d = within(dialog)
    for (const [name, href] of MENU_LINKS) expect(d.getByRole('link', { name })).toHaveAttribute('href', href)
    expect(d.getByRole('link', { name: 'Book now' })).toHaveAttribute('href', '/book')
    expect(d.getByRole('link', { name: 'Sign in' })).toBeVisible()
    expect(d.getByRole('button', { name: 'Close' })).toBeVisible()
  })

  it('a link closes the menu and navigates', async () => {
    const { router, user } = await open()
    const dialog = await screen.findByRole('dialog', { name: 'Menu' })
    await user.click(within(dialog).getByRole('link', { name: 'Services' }))
    await waitFor(() => expect(document.querySelector('dialog')).not.toHaveAttribute('open'))
    expect(router.state.location.pathname).toBe('/')
    expect(router.state.location.hash).toBe('#services')
  })

  it('Esc closes it and focus returns to the Menu button', async () => {
    const { user, button } = await open()
    await screen.findByRole('dialog', { name: 'Menu' })
    await user.keyboard('{Escape}')
    await waitFor(() => expect(document.querySelector('dialog')).not.toHaveAttribute('open'))
    expect(button).toHaveFocus()
  })
})

describe('in-page links move focus (FE-A11Y-02b)', () => {
  it('clicking Services in the header moves focus to #services', async () => {
    const { user } = renderApp('/')
    const nav = within(await screen.findByRole('navigation', { name: 'Main' }))
    await user.click(nav.getByRole('link', { name: 'Services' }))
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById('services')))
    expect(document.getElementById('services')).toHaveAttribute('tabindex', '-1')
  })

  it('from the menu sheet, a link moves focus to the section, not back to Menu', async () => {
    const { user } = renderApp('/nope')
    await user.click(await screen.findByRole('button', { name: 'Menu' }))
    const dialog = await screen.findByRole('dialog', { name: 'Menu' })
    await user.click(within(dialog).getByRole('link', { name: 'Contact' }))
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById('contact')))
  })
})

describe('the Account button (B4)', () => {
  const header = () => within(screen.getByRole('banner'))
  async function openPanel(path = '/nope') {
    setTestSession({ user: { id: 'user_ret' } })
    const ctx = renderApp(path)
    const button = await within(await screen.findByRole('banner')).findByRole('button', { name: 'Account' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    await ctx.user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    return { ...ctx, button }
  }

  it('signed in, one Account button opens My appointments, Standby list, My details and Sign out', async () => {
    await openPanel()
    expect(header().getByRole('link', { name: 'My appointments' })).toHaveAttribute('href', '/account/appointments')
    expect(header().getByRole('link', { name: 'Standby list' })).toHaveAttribute('href', '/account/standby')
    expect(header().getByRole('link', { name: 'My details' })).toHaveAttribute('href', '/account/profile')
    expect(header().getByRole('button', { name: 'Sign out' })).toBeVisible()
    expect(header().queryByRole('link', { name: 'Dashboard' })).toBeNull()
  })

  it('the panel is closed until the button is pressed', async () => {
    setTestSession({ user: { id: 'user_ret' } })
    renderApp('/nope')
    await within(await screen.findByRole('banner')).findByRole('button', { name: 'Account' })
    expect(header().queryByRole('link', { name: 'My appointments' })).toBeNull()
  })

  it('the owner also sees Dashboard', async () => {
    server.use(http.get(`${API}/me`, () => HttpResponse.json(meFixture({ isOwner: true }))))
    await openPanel()
    expect(await header().findByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/admin')
  })

  it('Esc closes it and focus returns to the button', async () => {
    const { user, button } = await openPanel()
    await user.keyboard('{Escape}')
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(button).toHaveFocus()
    expect(header().queryByRole('link', { name: 'My appointments' })).toBeNull()
  })

  it('a click outside closes it', async () => {
    const { user, button } = await openPanel()
    await user.click(document.body)
    expect(button).toHaveAttribute('aria-expanded', 'false')
  })

  it('following a link closes it and navigates', async () => {
    const { user, button, router } = await openPanel()
    await user.click(header().getByRole('link', { name: 'Standby list' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/account/standby'))
    expect(button).toHaveAttribute('aria-expanded', 'false')
  })

  it('signed out, the header shows Sign in, not Account', async () => {
    renderApp('/nope')
    expect(await within(await screen.findByRole('banner')).findByRole('link', { name: 'Sign in' })).toBeVisible()
    expect(header().queryByRole('button', { name: 'Account' })).toBeNull()
  })

  it('the menu sheet lists the account links, Standby list and My details included', async () => {
    setTestSession({ user: { id: 'user_ret' } })
    const { user } = renderApp('/nope')
    await user.click(await screen.findByRole('button', { name: 'Menu' }))
    const d = within(await screen.findByRole('dialog', { name: 'Menu' }))
    expect(await d.findByRole('link', { name: 'My appointments' })).toHaveAttribute('href', '/account/appointments')
    expect(d.getByRole('link', { name: 'Standby list' })).toHaveAttribute('href', '/account/standby')
    expect(d.getByRole('link', { name: 'My details' })).toHaveAttribute('href', '/account/profile')
    expect(d.getByRole('button', { name: 'Sign out' })).toBeVisible()
  })

  // Final review: the panel never outlives its page, and never covers what has focus
  it('closes when the page changes some other way (Back, a link elsewhere)', async () => {
    const { button, router } = await openPanel()
    await act(() => router.navigate('/consultation'))
    await waitFor(() => expect(button).toHaveAttribute('aria-expanded', 'false'))
  })

  it('closes when focus leaves it', async () => {
    const { user, button } = await openPanel()
    await user.tab()
    expect(header().getByRole('link', { name: 'My appointments' })).toHaveFocus()
    await user.tab()
    await user.tab()
    await user.tab()
    await user.tab()
    await user.tab()
    await waitFor(() => expect(button).toHaveAttribute('aria-expanded', 'false'))
  })
})

// F7.0 (F70-F): before anything has asked for Clerk the header offers Sign in; while Clerk loads after the
// "was signed in" hint, it shows neither Sign in nor Account (FE-AUTH-LAZY-07)
describe("the header before Clerk has loaded (F7.0)", () => {
  it("shows Sign in while Clerk has not been asked for", async () => {
    setTestSession({ isLoaded: false, isIdle: true })
    renderApp("/nope")
    expect(await within(await screen.findByRole("banner")).findByRole("link", { name: "Sign in" })).toBeVisible()
  })
  it("shows neither Sign in nor Account while Clerk loads after the was-signed-in hint", async () => {
    setTestSession({ isLoaded: false, isIdle: false, isHinted: true })
    renderApp("/nope")
    const banner = within(await screen.findByRole("banner"))
    expect(banner.getByRole("link", { name: "Book now" })).toBeVisible()
    expect(banner.queryByRole("link", { name: "Sign in" })).toBeNull()
    expect(banner.queryByRole("button", { name: "Account" })).toBeNull()
  })
})

// Final review, Important 1: a hover, touch or focus on Sign in starts Clerk; the link must stay put meanwhile,
// or a tap on a phone lands on nothing and keyboard focus falls to the page (F70-F: blank only after the hint)
describe("Sign in stays while Clerk loads after a touch, hover or focus (F7.0 review)", () => {
  it("keeps the Sign in link in the bar and the menu", async () => {
    setTestSession({ isLoaded: false, isIdle: false, isHinted: false })
    const { user } = renderApp("/nope")
    expect(await within(await screen.findByRole("banner")).findByRole("link", { name: "Sign in" })).toBeVisible()
    await user.click(screen.getByRole("button", { name: "Menu" }))
    const d = within(await screen.findByRole("dialog", { name: "Menu" }))
    expect(d.getByRole("link", { name: "Sign in" })).toBeVisible()
  })
})

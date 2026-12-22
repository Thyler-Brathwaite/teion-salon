import { act, screen, waitFor, within } from '@testing-library/react'
import { toast } from 'react-toastify'
import { describe, expect, it, vi } from 'vitest'
import { setTestSession, testSession } from '../support/fakeSession.jsx'
import { renderApp } from '../support/renderApp.jsx'
import { routes } from '../../src/routes.jsx'

function Thrower() {
  throw new Error('kaboom')
}

describe('app shell', () => {
  it('FE-SHELL-01: an unknown path shows the not-found page', async () => {
    renderApp('/nope')
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/')
    expect(document.title).toBe("Page not found · Teion's Salon")
  })

  it('FE-SHELL-02: a crashing page shows the error page with the phone number', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const custom = [{ ...routes[0], children: [...routes[0].children, { path: 'boom', element: <Thrower /> }] }]
    renderApp('/boom', { routes: custom })
    expect(await screen.findByRole('heading', { name: 'Something went wrong' })).toBeVisible()
    expect(screen.getByRole('link', { name: /868\) 752-3174/ })).toHaveAttribute('href', 'tel:+18687523174')
  })

  it('FE-SHELL-04: signing out clears private data and keeps other storage', async () => {
    setTestSession({ user: { id: 'user_ret' } })
    sessionStorage.setItem('teion:idem:book:x', 'k')
    sessionStorage.setItem('other', 'o')
    const { router, queryClient, user } = renderApp('/')
    await waitFor(() => expect(queryClient.getQueryCache().getAll().some((q) => q.state.data)).toBe(true))
    const signedOutAt = Date.now()
    await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Account' }))
    await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(testSession.signOutCalls).toBe(1))
    // Nothing fetched before sign-out survives. The landing page's public queries
    // (salon, services) may refetch at once, so they may hold fresh data, never old.
    await waitFor(() => expect(queryClient.getQueryData(['me'])).toBeUndefined())
    const stale = queryClient.getQueryCache().getAll().filter((q) => q.state.data !== undefined && q.state.dataUpdatedAt < signedOutAt)
    expect(stale.map((q) => q.queryKey)).toEqual([])
    expect(sessionStorage.getItem('teion:idem:book:x')).toBeNull()
    expect(sessionStorage.getItem('other')).toBe('o')
    expect(await within(screen.getByRole('banner')).findByRole('link', { name: 'Sign in' })).toBeVisible()
    expect(router.state.location.pathname).toBe('/')
  })

  // Signed out while a private page was still showing, its guard sent people on to the sign-in form (2026-12-21)
  it('FE-SHELL-04b: signing out on a private page leaves it first, then ends the session', async () => {
    setTestSession({ user: { id: 'user_ret' } })
    const { router, user } = renderApp('/account/profile')
    await screen.findByRole('heading', { level: 1, name: 'My details' })
    const seen = []
    router.subscribe((s) => seen.push([s.location.pathname, testSession.signOutCalls]))
    await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Account' }))
    await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(testSession.signOutCalls).toBe(1))
    expect(seen.find(([path]) => path === '/')).toEqual(['/', 0])
    expect(seen.map(([path]) => path)).not.toContain('/sign-in')
    expect(router.state.location.pathname).toBe('/')
  })

  it('FE-SHELL-02b (Review Focus 5): a stale deployment shows the refresh page', async () => {
    const stale = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module: /assets/x.js'))
    const custom = [{ ...routes[0], children: [...routes[0].children, { path: 'stale', lazy: stale }] }]
    renderApp('/stale', { routes: custom })
    expect(await screen.findByRole('heading', { name: 'This page needs a refresh' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Reload page' })).toBeVisible()
  })

  it('FE-SHELL-02b (Review Focus 5): a failed CSS preload also shows the refresh page', async () => {
    const stale = () => Promise.reject(new Error('Unable to preload CSS for /assets/x.css'))
    const custom = [{ ...routes[0], children: [...routes[0].children, { path: 'stale-css', lazy: stale }] }]
    renderApp('/stale-css', { routes: custom })
    expect(await screen.findByRole('heading', { name: 'This page needs a refresh' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Reload page' })).toBeVisible()
  })

  // A missing file comes back as the home page, so Safari complains about its type instead (Phase 7, Review Focus 1)
  it('FE-SHELL-06: a stale deployment on an iPhone shows the refresh page too', async () => {
    const stale = () => Promise.reject(new TypeError("'text/html' is not a valid JavaScript MIME type."))
    const custom = [{ ...routes[0], children: [...routes[0].children, { path: 'stale-ios', lazy: stale }] }]
    renderApp('/stale-ios', { routes: custom })
    expect(await screen.findByRole('heading', { name: 'This page needs a refresh' })).toBeVisible()
  })

  it('shows a toast', async () => {
    renderApp('/')
    await screen.findByRole('banner')
    act(() => {
      toast('Saved')
    })
    expect(await screen.findByText('Saved')).toBeVisible()
  })

  it('has the page landmarks and a skip link first', async () => {
    renderApp('/')
    expect(await screen.findByRole('banner')).toBeVisible()
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeVisible()
    expect(screen.getByRole('main')).toBeVisible()
    expect(screen.getByRole('contentinfo')).toBeVisible()
    expect(screen.getAllByRole('link')[0]).toHaveAccessibleName('Skip to content')
  })
})

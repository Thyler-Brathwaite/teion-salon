import { render, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import RouteError from '../../src/pages/RouteError.jsx'
import { setTestSession } from '../support/fakeSession.jsx'
import { renderApp } from '../support/renderApp.jsx'
import { SITE } from '../../src/seo/site.js'
import Seo from '../../src/seo/Seo.jsx'

const noindex = () => document.head.querySelectorAll('meta[name="robots"][content="noindex"]')

describe('Seo (FE-SEO-04)', () => {
  it('marks the not-found page noindex', async () => {
    renderApp('/nope')
    await waitFor(() => expect(noindex()).toHaveLength(1))
  })
  it('marks sign-in noindex', async () => {
    renderApp('/sign-in')
    await waitFor(() => expect(noindex()).toHaveLength(1))
  })
  it('marks sign-up noindex', async () => {
    renderApp('/sign-up')
    await waitFor(() => expect(noindex()).toHaveLength(1))
  })
  it('marks /book noindex when signed in', async () => {
    setTestSession({ user: { id: 'user_ret' } })
    renderApp('/book')
    await waitFor(() => expect(noindex()).toHaveLength(1))
  })
  it('leaves the landing indexable', async () => {
    renderApp('/')
    await waitFor(() => expect(document.title).toBe(SITE.title))
    expect(noindex()).toHaveLength(0)
  })
})

describe('Seo on errors (FE-SEO-04)', () => {
  it('marks a route error page noindex, once', async () => {
    const Boom = () => {
      throw new Error('kaboom')
    }
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    renderApp('/', { routes: [{ path: '/', element: <Boom />, errorElement: <RouteError /> }] })
    await waitFor(() => expect(noindex()).toHaveLength(1))
    spy.mockRestore()
  })
})

describe('Seo titles (FE-SEO-05)', () => {
  it('keeps exactly one title element and the right title while navigating', async () => {
    const { router } = renderApp('/')
    const titles = () => document.querySelectorAll('title')
    await waitFor(() => expect(document.title).toBe(SITE.title))
    expect(titles()).toHaveLength(1)
    await router.navigate('/nope')
    await waitFor(() => expect(document.title).toBe("Page not found · Teion's Salon"))
    expect(titles()).toHaveLength(1)
    expect(noindex()).toHaveLength(1)
    await router.navigate('/')
    await waitFor(() => expect(document.title).toBe(SITE.title))
    expect(titles()).toHaveLength(1)
    expect(noindex()).toHaveLength(0)
    await router.navigate('/consultation')
    await waitFor(() => expect(document.title).toBe("Book a hair consultation · Teion's Salon"))
    expect(titles()).toHaveLength(1)
    expect(noindex()).toHaveLength(0)
    await router.navigate('/')
    await waitFor(() => expect(document.title).toBe(SITE.title))
    expect(titles()).toHaveLength(1)
  })
})

describe('Seo canonical on noindex pages (FE-SEO-04b)', () => {
  const seedHead = () => {
    document.head.innerHTML =
      '<title>Home</title><meta name="description" content="Original description"><link rel="canonical" href="https://example.com/">'
  }
  const canonical = () => document.head.querySelectorAll('link[rel="canonical"]')

  it('the not-found page has no canonical link', async () => {
    seedHead()
    renderApp('/nope')
    await waitFor(() => expect(noindex()).toHaveLength(1))
    expect(canonical()).toHaveLength(0)
  })
  it('sign-in has no canonical link', async () => {
    seedHead()
    renderApp('/sign-in')
    await waitFor(() => expect(noindex()).toHaveLength(1))
    expect(canonical()).toHaveLength(0)
  })
  it('after a noindex page unmounts, the original canonical and description are back', async () => {
    seedHead()
    const { unmount } = render(<Seo title="Gone" noindex />)
    await waitFor(() => expect(noindex()).toHaveLength(1))
    expect(canonical()).toHaveLength(0)
    unmount()
    expect(noindex()).toHaveLength(0)
    expect(canonical()).toHaveLength(1)
    expect(canonical()[0].getAttribute('href')).toBe('https://example.com/')
    expect(document.head.querySelector('meta[name="description"]').getAttribute('content')).toBe('Original description')
    expect(document.title).toBe('Home')
  })
})

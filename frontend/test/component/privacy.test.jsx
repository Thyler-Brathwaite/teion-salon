import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderApp } from '../support/renderApp.jsx'
import { requests } from '../support/server.js'

// FE-PRIV-01: the public privacy notice (12 §4.2, F3-N)
describe('/privacy', () => {
  it('FE-PRIV-01: the notice, signed out, indexable, with its canonical, and no API call', async () => {
    renderApp('/privacy')
    expect(await screen.findByRole('heading', { level: 1, name: 'Privacy' })).toBeVisible()
    const main = screen.getByRole('main')
    expect(within(main).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Who we are',
      'What we keep',
      'Why',
      'Who helps us run the site',
      'How long',
      'Your choices',
      'Questions',
    ])
    await waitFor(() => expect(document.title).toBe("Privacy · Teion's Salon"))
    expect(document.head.querySelector('meta[name="robots"]')).toBeNull()
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toMatch(/\/privacy$/)
    expect(screen.getByText("We don't sell your details or use them for advertising.")).toBeVisible()
    expect(within(main).getByRole('link', { name: 'My details' })).toHaveAttribute('href', '/account/profile')
    for (const link of within(main).getAllByRole('link', { name: '(868) 752-3174' })) {
      expect(link).toHaveAttribute('href', 'tel:+18687523174')
    }
    expect(screen.queryByText(/legal advice/)).toBeNull()
    expect(requests.filter((r) => r.path.startsWith('/api/'))).toEqual([])
  })
})

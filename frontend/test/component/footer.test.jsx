// Small fixes (2026-12-07): the footer shows the live hours from GET /salon, the fixed text as fallback (FE-HRS-FOOT-02).
import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { salonFixture } from '../support/fixtures/salon.js'
import { renderApp } from '../support/renderApp.jsx'
import { API, server } from '../support/server.js'

const open = [{ start: '09:00', end: '17:00' }]
const FIXED = ['Monday and Wednesday to Saturday, 9 AM to 5 PM', 'Closed Tuesday and Sunday']
const footer = () => within(screen.getByRole('contentinfo'))

async function renderHome() {
  renderApp('/')
  await screen.findByRole('heading', { level: 1, name: "Teion's Salon" })
}

describe('the footer hours (FE-HRS-FOOT-02)', () => {
  it('02a: shows the hours the salon answers with', async () => {
    const hours = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, intervals: [0, 5].includes(weekday) ? [] : open }))
    server.use(http.get(`${API}/salon`, () => HttpResponse.json(salonFixture({ hours }))))
    await renderHome()
    await waitFor(() => expect(footer().getByText('Monday to Thursday and Saturday, 9 AM to 5 PM')).toBeInTheDocument())
    expect(footer().getByText('Closed Friday and Sunday')).toBeInTheDocument()
    expect(footer().queryByText('Closed Tuesday and Sunday')).toBeNull()
  })

  it('02b: shows the fixed hours when the salon cannot answer', { timeout: 20000 }, async () => {
    server.use(http.get(`${API}/salon`, () => new HttpResponse(null, { status: 500 })))
    await renderHome()
    // Only once the hours query has settled into its error (after its retries): the section says so
    expect(await screen.findByText('Opening hours are unavailable right now. Call us to check.', {}, { timeout: 15000 })).toBeInTheDocument()
    for (const line of FIXED) expect(footer().getByText(line)).toBeInTheDocument()
  })

  it('02c: shows the fixed hours while the answer is on its way', async () => {
    let answer
    const answered = new Promise((resolve) => (answer = resolve))
    server.use(
      http.get(`${API}/salon`, async () => {
        await answered
        return HttpResponse.json(salonFixture())
      }),
    )
    await renderHome()
    for (const line of FIXED) expect(footer().getByText(line)).toBeInTheDocument()
    answer()
  })
})

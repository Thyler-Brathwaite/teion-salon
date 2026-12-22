// F7b: Today (FE-ADM-33 the day arrows hold still; FE-ADM-35 Freed today and Tomorrow, Task 5).
import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADMIN_NOW, at, freedFixture } from '../support/fixtures/admin.js'
import { meFixture } from '../support/fixtures/me.js'
import { pinDate } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { renderApp } from '../support/renderApp.jsx'
import { API, apiCalls, server } from '../support/server.js'
import { setWide } from '../support/viewport.js'

const asOwner = () => {
  setTestSession({ user: { id: 'user_owner' } })
  server.use(http.get(`${API}/me`, () => HttpResponse.json(meFixture({ isOwner: true }))))
}

beforeEach(() => {
  asOwner()
  setWide()
})
afterEach(() => vi.useRealTimers())

async function openToday(path = '/admin') {
  pinDate(ADMIN_NOW)
  const app = renderApp(path)
  await screen.findByRole('list', { name: 'The chair, in time order' })
  return app
}

// The head's controls, in DOM order (what the eye reads and the tab order follows)
const headControls = () => [...document.querySelector('.today-head .adm-head-actions').children]

describe('FE-ADM-33: the day arrows hold still (owner 2026-11-08, F7B-J)', () => {
  it('on today, Back to today keeps its place but is hidden from sight, screen readers and the tab order', async () => {
    await openToday()
    expect(screen.queryByRole('link', { name: 'Back to today' })).toBeNull()
    const back = document.querySelector('[data-back-to-today]')
    expect(back).not.toBeNull()
    expect(back).toHaveAttribute('aria-hidden', 'true')
    expect(back).toHaveAttribute('tabindex', '-1')
    expect(back).toHaveAttribute('data-hidden', 'true')
  })

  it('sits left of the arrows, and + Book stays last', async () => {
    await openToday('/admin?date=2026-11-05')
    const names = headControls().map((el) => el.getAttribute('aria-label') ?? el.textContent.trim())
    expect(names).toEqual(['Back to today', 'Previous day', 'Next day', '+ Book'])
    expect(screen.getByRole('link', { name: 'Back to today' })).toHaveAttribute('href', '/admin')
    expect(document.querySelector('[data-back-to-today]')).not.toHaveAttribute('data-hidden')
  })

  it('ten clicks on › from today walk ten days forward and never land on Back to today', async () => {
    const { router, user } = await openToday()
    for (let i = 0; i < 10; i += 1) await user.click(screen.getByRole('link', { name: 'Next day' }))
    expect(router.state.location.search).toBe('?date=2026-11-14')
  })
})

const needsYou = () => screen.getByRole('region', { name: 'Needs you' })
const panel = (name) => within(needsYou()).getByRole('region', { name: new RegExp(`^${name}`) })
const freedAnswer = (rows) => server.use(http.get(`${API}/admin/freed`, () => HttpResponse.json({ data: rows })))

describe('FE-ADM-35: Needs you without failed emails; Freed today (F7B-G, F7B-H)', () => {
  it('Needs you lists outcome, approval, then freed time; failed emails are no longer asked for here', async () => {
    await openToday()
    const titles = within(needsYou())
      .getAllByRole('heading', { level: 3 })
      .map((h) => h.textContent)
    expect(titles).toEqual(['Needs an outcome (2)', 'Waiting for approval (1)', 'Freed today with standby clients (1)'])
    expect(apiCalls.some((c) => c.path === '/api/v1/admin/notifications')).toBe(false)
    expect(within(needsYou()).queryByText(/Emails that failed/)).toBeNull()
  })

  it('a freed row names the time, service and how many wait; Call list opens the cancelled appointment', async () => {
    await openToday()
    const row = within(panel('Freed today')).getByRole('listitem')
    expect(row).toHaveTextContent('Sat 7 Nov, 11:00 AM · Hair Styling')
    expect(row).toHaveTextContent('2 on standby')
    expect(within(row).getByRole('link', { name: 'Call list' })).toHaveAttribute('href', '/admin/appointments/appt-dana-sat')
  })

  it('Hold while I call sends a keyed hold for that time and service, then shows its end time', async () => {
    const { user } = await openToday()
    const row = within(panel('Freed today')).getByRole('listitem')
    await user.click(within(row).getByRole('button', { name: 'Hold while I call' }))
    await waitFor(() => expect(apiCalls.some((c) => c.method === 'POST' && c.path === '/api/v1/admin/holds')).toBe(true))
    const call = apiCalls.find((c) => c.method === 'POST' && c.path === '/api/v1/admin/holds')
    expect(call.key).toMatch(/^[0-9a-f-]{36}$/)
    await waitFor(() => expect(call.body).toEqual({ serviceId: 'svc-hair-styling', startAt: at('2026-11-07', '11:00') }))
    expect(await within(row).findByText('Held until 10:50 AM')).toBeInTheDocument()
  })

  it('a held row shows its end time and no Hold; canHold false offers no Hold; rows no longer free or with no one waiting are not shown', async () => {
    const [base] = freedFixture().data
    freedAnswer([
      { ...base, appointmentId: 'f-held', canHold: false, hold: { id: 'hold-9', expiresAt: '2026-11-04T14:52:00.000Z', extendedOnce: false } },
      { ...base, appointmentId: 'f-soon', startAt: at('2026-11-04', '15:00'), salonDate: '2026-11-04', canHold: false },
      { ...base, appointmentId: 'f-taken', stillFree: false, canHold: false },
      { ...base, appointmentId: 'f-nobody', candidates: 0 },
    ])
    await openToday()
    const rows = within(panel('Freed today')).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('Held until 10:52 AM')
    expect(within(rows[0]).queryByRole('button', { name: 'Hold while I call' })).toBeNull()
    expect(rows[1]).toHaveTextContent('Wed 4 Nov, 3:00 PM')
    expect(within(rows[1]).queryByRole('button', { name: 'Hold while I call' })).toBeNull()
    expect(within(rows[1]).getByRole('link', { name: 'Call list' })).toBeVisible()
  })

  it('a refused hold says why on the row', async () => {
    server.use(http.post(`${API}/admin/holds`, () => HttpResponse.json({ error: { code: 'SLOT_UNAVAILABLE' } }, { status: 409 })))
    const { user } = await openToday()
    const row = within(panel('Freed today')).getByRole('listitem')
    await user.click(within(row).getByRole('button', { name: 'Hold while I call' }))
    expect(await within(row).findByRole('alert')).toHaveTextContent('That time was just booked.')
  })
})

describe('FE-ADM-35: the Tomorrow line (F7B-I)', () => {
  const tomorrow = () => screen.getByRole('region', { name: 'Tomorrow' })

  it('says how many are booked and who is first, and links to tomorrow', async () => {
    await openToday()
    expect(await within(tomorrow()).findByText('1 booked · first at 10:00 AM, Keisha M.')).toBeVisible()
    expect(within(tomorrow()).getByRole('link', { name: /Thu 5 Nov/ })).toHaveAttribute('href', '/admin?date=2026-11-05')
    expect(apiCalls.some((c) => c.path === '/api/v1/admin/appointments' && c.query.from === '2026-11-05' && c.query.to === '2026-11-05' && c.query.status === 'confirmed')).toBe(true)
  })

  it('nothing booked yet, and a closed tomorrow', async () => {
    server.use(http.get(`${API}/admin/appointments`, () => HttpResponse.json({ data: [], nextCursor: null })))
    await openToday()
    expect(await within(tomorrow()).findByText('Nothing booked yet')).toBeVisible()
  })

  it('a closed tomorrow (Tuesday)', async () => {
    pinDate(new Date(at('2026-11-02', '10:30')))
    renderApp('/admin')
    await screen.findByRole('list', { name: 'The chair, in time order' })
    expect(await within(tomorrow()).findByText('Closed')).toBeVisible()
  })

  it('is not shown on another day', async () => {
    await openToday('/admin?date=2026-11-05')
    expect(screen.queryByRole('region', { name: 'Tomorrow' })).toBeNull()
  })
})

describe('final review, Important 1: the arrows after any other navigation', () => {
  it('›, then the nav\'s Today link, then › lands on tomorrow (not two days on)', async () => {
    const { router, user } = await openToday()
    await user.click(screen.getByRole('link', { name: 'Next day' }))
    await screen.findByRole('heading', { level: 1, name: 'Thursday 5 November' })
    await user.click(within(screen.getByRole('navigation', { name: 'Admin' })).getByRole('link', { name: /^Today/ }))
    await screen.findByRole('heading', { level: 1, name: 'Today · Wed 4 Nov' })
    await user.click(screen.getByRole('link', { name: 'Next day' }))
    expect(router.state.location.search).toBe('?date=2026-11-05')
  })

  it('‹, then the browser\'s Back, then › lands on tomorrow (not on today again)', async () => {
    const { router, user } = await openToday()
    await user.click(screen.getByRole('link', { name: 'Previous day' }))
    await screen.findByRole('heading', { level: 1, name: 'Tuesday 3 November' })
    await router.navigate(-1)
    await screen.findByRole('heading', { level: 1, name: 'Today · Wed 4 Nov' })
    await user.click(screen.getByRole('link', { name: 'Next day' }))
    expect(router.state.location.search).toBe('?date=2026-11-05')
  })
})

// F7c part 1: the Schedule page (FE-ADM-20..22, 39, 41; plan 2026-11-11, F7C1-B..I).
import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADMIN_NOW, TOMORROW, adminAppointment, at } from '../support/fixtures/admin.js'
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
const adminNav = () => screen.getByRole('navigation', { name: 'Admin' })
const tab = (name) => screen.getByRole('tab', { name })

beforeEach(() => {
  asOwner()
  setWide()
})
afterEach(() => vi.useRealTimers())

export async function openSchedule(path = '/admin/schedule') {
  pinDate(ADMIN_NOW)
  const app = renderApp(path)
  await screen.findByRole('heading', { level: 1, name: 'Schedule' })
  return app
}

describe('FE-ADM-41: Schedule tabs', () => {
  it('opens on Opening hours, with the four tabs and Schedule current in the nav', async () => {
    await openSchedule()
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Opening hours', 'Closures', 'Booking settings', 'New-client windows'])
    expect(tab('Opening hours')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel', { name: 'Opening hours' })).toBeVisible()
    expect(within(adminNav()).getByRole('link', { name: /^Schedule/ })).toHaveAttribute('aria-current', 'page')
  })

  it('each tab is in the address; Back returns to the previous tab; a direct visit opens its tab', async () => {
    const { user, router } = await openSchedule()
    await user.click(tab('Closures'))
    expect(router.state.location.search).toBe('?tab=closures')
    expect(tab('Closures')).toHaveAttribute('aria-selected', 'true')
    await user.click(tab('New-client windows'))
    expect(router.state.location.search).toBe('?tab=windows')
    await router.navigate(-1)
    await waitFor(() => expect(tab('Closures')).toHaveAttribute('aria-selected', 'true'))
    router.dispose()
    document.body.innerHTML = ''

    await openSchedule('/admin/schedule?tab=settings')
    expect(tab('Booking settings')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel', { name: 'Booking settings' })).toBeVisible()
  })

  it('an unknown tab opens Opening hours', async () => {
    await openSchedule('/admin/schedule?tab=nope')
    expect(tab('Opening hours')).toHaveAttribute('aria-selected', 'true')
  })
})

// ---- Opening hours (FE-ADM-20, F7C1-D) ----
const day = (name) => screen.getByRole('group', { name })
const put = (path) => apiCalls.filter((c) => c.method === 'PUT' && c.path === `/api/v1${path}`)
async function openHours() {
  const app = await openSchedule()
  await screen.findByRole('group', { name: 'Monday' })
  return app
}

describe('FE-ADM-20: opening hours', () => {
  it('20a: seven days Monday first; Tuesday and Sunday closed; times every 15 minutes from 6:00 AM to 10:00 PM', async () => {
    await openHours()
    expect(screen.getAllByRole('group').map((g) => g.querySelector('legend').textContent)).toEqual([
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
      'Sunday',
    ])
    expect(within(day('Tuesday')).getByRole('switch', { name: 'Open on Tuesday' })).not.toBeChecked()
    expect(within(day('Tuesday')).getByText('Closed')).toBeVisible()
    expect(within(day('Sunday')).queryByRole('combobox')).toBeNull()
    const opens = within(day('Monday')).getByRole('combobox', { name: 'Opens' })
    expect(opens).toHaveValue('09:00')
    const options = within(opens).getAllByRole('option')
    expect(options[0]).toHaveTextContent('6:00 AM')
    expect(options.at(-1)).toHaveTextContent('10:00 PM')
    expect(options).toHaveLength(65)
    expect(screen.getByText("Changing hours doesn't move booked appointments. Update your Google Business Profile hours too, so Google Maps matches.")).toBeVisible()
  })

  it('20b: open Tuesday, a break on Monday, then Save sends all seven days with the version', async () => {
    const { user } = await openHours()
    expect(screen.getByRole('button', { name: 'Save hours' })).toBeDisabled()
    await user.click(within(day('Tuesday')).getByRole('switch', { name: 'Open on Tuesday' }))
    expect(within(day('Tuesday')).getByRole('combobox', { name: 'Opens' })).toHaveValue('09:00')
    expect(within(day('Tuesday')).getByRole('combobox', { name: 'Closes' })).toHaveValue('17:00')
    await user.click(within(day('Monday')).getByRole('button', { name: 'Add break' }))
    expect(within(day('Monday')).getByRole('combobox', { name: 'Break starts' })).toHaveValue('12:00')
    expect(within(day('Monday')).getByRole('combobox', { name: 'Back at' })).toHaveValue('13:00')
    expect(within(day('Monday')).getByRole('button', { name: 'Remove break' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Save hours' }))
    await waitFor(() => expect(put('/admin/opening-hours')).toHaveLength(1))
    const nine5 = [{ start: '09:00', end: '17:00' }]
    expect(put('/admin/opening-hours')[0].body).toEqual({
      days: [
        { weekday: 0, intervals: [] },
        {
          weekday: 1,
          intervals: [
            { start: '09:00', end: '12:00' },
            { start: '13:00', end: '17:00' },
          ],
        },
        { weekday: 2, intervals: nine5 },
        { weekday: 3, intervals: nine5 },
        { weekday: 4, intervals: nine5 },
        { weekday: 5, intervals: nine5 },
        { weekday: 6, intervals: nine5 },
      ],
      version: 3,
    })
    expect(await screen.findByText('Saved.')).toBeVisible()
  })

  it('20c: times that cannot work are explained on their day and block Save; a server refusal shows on the right day', async () => {
    const { user } = await openHours()
    await user.selectOptions(within(day('Wednesday')).getByRole('combobox', { name: 'Closes' }), '08:00')
    expect(within(day('Wednesday')).getByText('Closing must be after opening.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Save hours' })).toBeDisabled()
    await user.selectOptions(within(day('Wednesday')).getByRole('combobox', { name: 'Closes' }), '17:00')

    await user.click(within(day('Friday')).getByRole('button', { name: 'Add break' }))
    await user.selectOptions(within(day('Friday')).getByRole('combobox', { name: 'Back at' }), '12:00')
    expect(within(day('Friday')).getByText('The break needs a gap: come back after it starts.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Save hours' })).toBeDisabled()
    await user.click(within(day('Friday')).getByRole('button', { name: 'Remove break' }))

    server.use(
      http.put(`${API}/admin/opening-hours`, () =>
        HttpResponse.json(
          { error: { code: 'VALIDATION_FAILED', message: 'x', details: { fields: [{ location: 'body', path: 'days.0.intervals.0.end', message: 'must be after start' }] } } },
          { status: 400 },
        ),
      ),
    )
    await user.click(within(day('Sunday')).getByRole('switch', { name: 'Open on Sunday' }))
    await user.click(screen.getByRole('button', { name: 'Save hours' }))
    expect(await within(day('Sunday')).findByText("These times weren't accepted. Check them and save again.")).toBeVisible()
    expect(within(day('Monday')).queryByText("These times weren't accepted. Check them and save again.")).toBeNull()
  })

  it('20d: changed elsewhere keeps the edit until Reload', async () => {
    server.use(http.put(`${API}/admin/opening-hours`, () => HttpResponse.json({ error: { code: 'VERSION_CONFLICT', message: 'x' } }, { status: 409 })))
    const { user } = await openHours()
    await user.click(within(day('Tuesday')).getByRole('switch', { name: 'Open on Tuesday' }))
    await user.click(screen.getByRole('button', { name: 'Save hours' }))
    expect(await screen.findByText('Changed elsewhere. Reload to see the latest, then make your change again.')).toBeVisible()
    expect(within(day('Tuesday')).getByRole('switch', { name: 'Open on Tuesday' })).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Reload' }))
    await waitFor(() => expect(within(day('Tuesday')).getByRole('switch', { name: 'Open on Tuesday' })).not.toBeChecked())
    expect(screen.queryByText('Changed elsewhere. Reload to see the latest, then make your change again.')).toBeNull()
  })

  it('20e: appointments now outside the hours are listed with links; they stay booked', async () => {
    const late = adminAppointment({ id: 'appt-keisha-late', clientKey: 'keisha', serviceId: 'svc-hair-care', startAt: at(TOMORROW, '16:00') })
    server.use(
      http.put(`${API}/admin/opening-hours`, async ({ request }) => {
        const { days, version } = await request.json()
        return HttpResponse.json({ days, version: version + 1, appointmentsOutsideNewHours: [late] })
      }),
    )
    const { user } = await openHours()
    await user.selectOptions(within(day('Thursday')).getByRole('combobox', { name: 'Closes' }), '15:00')
    await user.click(screen.getByRole('button', { name: 'Save hours' }))
    const list = await screen.findByRole('list', { name: 'Outside your new hours' })
    expect(screen.getByText('These appointments are now outside your hours. They stay booked. Move or cancel them if you need to.')).toBeVisible()
    const link = within(list).getByRole('link')
    expect(link).toHaveTextContent('Keisha M. · Thu 5 Nov, 4:00 PM · Hair Care')
    expect(link).toHaveAttribute('href', '/admin/appointments/appt-keisha-late')
  })

  it('41b: an edit survives a look at another tab; Discard puts the saved hours back', async () => {
    const { user } = await openHours()
    expect(screen.queryByText('Unsaved changes')).toBeNull()
    await user.click(within(day('Tuesday')).getByRole('switch', { name: 'Open on Tuesday' }))
    expect(screen.getByText('Unsaved changes')).toBeVisible()
    await user.click(tab('Closures'))
    await user.click(tab('Opening hours'))
    expect(within(await screen.findByRole('group', { name: 'Tuesday' })).getByRole('switch', { name: 'Open on Tuesday' })).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Discard' }))
    expect(within(day('Tuesday')).getByRole('switch', { name: 'Open on Tuesday' })).not.toBeChecked()
    expect(screen.queryByText('Unsaved changes')).toBeNull()
  })
})

// Follow-up E (BE-H): Save is pinned to the bottom of the screen while there are unsaved changes
describe('FE-ADM-60: the Save bar', () => {
  const bar = () => document.querySelector('.adm-savebar')

  it('Hours: in the page with Save disabled until a change; pinned with Unsaved changes, Discard and Save after one', async () => {
    const { user } = await openHours()
    expect(bar()).not.toHaveClass('adm-savebar--pinned')
    expect(within(bar()).getByRole('button', { name: 'Save hours' })).toBeDisabled()
    await user.click(within(day('Tuesday')).getByRole('switch', { name: 'Open on Tuesday' }))
    expect(bar()).toHaveClass('adm-savebar--pinned')
    expect(within(bar()).getByText('Unsaved changes')).toBeVisible()
    expect(within(bar()).getByRole('button', { name: 'Save hours' })).toBeEnabled()
    await user.click(within(bar()).getByRole('button', { name: 'Discard' }))
    expect(bar()).not.toHaveClass('adm-savebar--pinned')
  })

  it('Settings: the same bar, named Save settings', async () => {
    const { user } = await openSchedule('/admin/schedule?tab=settings')
    await screen.findByRole('combobox', { name: 'Minimum notice' })
    expect(bar()).not.toHaveClass('adm-savebar--pinned')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Minimum notice' }), screen.getAllByRole('option', { name: '24 hours' })[0])
    expect(bar()).toHaveClass('adm-savebar--pinned')
    expect(within(bar()).getByRole('button', { name: 'Save settings' })).toBeEnabled()
    await user.click(within(bar()).getByRole('button', { name: 'Discard' }))
    expect(bar()).not.toHaveClass('adm-savebar--pinned')
  })
})

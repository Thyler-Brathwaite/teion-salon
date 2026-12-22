// F7c part 1, Task 5: the Booking settings tab (FE-ADM-39, 41c; plan 2026-11-11, F7C1-G, F7C1-H).
import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADMIN_NOW, bookingSettingsFixture } from '../support/fixtures/admin.js'
import { meFixture } from '../support/fixtures/me.js'
import { pinDate } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { renderApp } from '../support/renderApp.jsx'
import { API, apiCalls, server } from '../support/server.js'
import { setWide } from '../support/viewport.js'

beforeEach(() => {
  setTestSession({ user: { id: 'user_owner' } })
  server.use(http.get(`${API}/me`, () => HttpResponse.json(meFixture({ isOwner: true }))))
  setWide()
})
afterEach(() => vi.useRealTimers())

const puts = () => apiCalls.filter((c) => c.method === 'PUT' && c.path === '/api/v1/admin/settings/booking')
const field = (name) => screen.getByRole('combobox', { name })
const save = () => screen.getByRole('button', { name: 'Save settings' })

async function openSettings() {
  pinDate(ADMIN_NOW)
  const app = renderApp('/admin/schedule?tab=settings')
  await screen.findByRole('heading', { level: 1, name: 'Schedule' })
  await screen.findByRole('combobox', { name: 'Minimum notice' })
  return app
}

describe('FE-ADM-39: booking settings', () => {
  it('39a: each setting shows its value in words with a sentence that explains it', async () => {
    await openSettings()
    expect(field('Minimum notice')).toHaveDisplayValue('12 hours')
    expect(field('Minimum notice')).toHaveAccessibleDescription("Clients can't book a time sooner than this.")
    expect(screen.getByRole('radio', { name: 'Every 30 minutes' })).toBeChecked()
    expect(field('Gap after each appointment')).toHaveDisplayValue('15 minutes')
    expect(field('Book ahead up to')).toHaveDisplayValue('3 months')
    expect(field('Upcoming bookings per client')).toHaveDisplayValue('3')
    expect(field('Cancel online up to, after booking')).toHaveDisplayValue('48 hours')
    expect(field('Cancel online until, before the appointment')).toHaveDisplayValue('48 hours')
    expect(field('Standby entries leave, before their day')).toHaveDisplayValue('48 hours')
    expect(field('Standby entries per client')).toHaveDisplayValue('3')
    expect(field('Hold while I call lasts')).toHaveDisplayValue('20 minutes')
    expect(screen.getByRole('textbox', { name: 'Salon phone' })).toHaveValue('(868) 752-3174')
    expect(save()).toBeDisabled()
  })

  it('39a: a stored value not on a list is shown as it is', async () => {
    server.use(http.get(`${API}/admin/settings/booking`, () => HttpResponse.json(bookingSettingsFixture({ minNoticeMinutes: 90 }))))
    await openSettings()
    expect(field('Minimum notice')).toHaveDisplayValue('1 hour 30 minutes')
  })

  it('39a: Save sends every field in its server unit with the version, never the timezone or the grid', async () => {
    const { user } = await openSettings()
    await user.selectOptions(field('Minimum notice'), '24 hours')
    await user.click(screen.getByRole('radio', { name: 'Every hour' }))
    await user.selectOptions(field('Book ahead up to'), '2 months')
    await user.click(save())
    await waitFor(() => expect(puts()).toHaveLength(1))
    expect(puts()[0].body).toEqual({
      startIncrementMinutes: 60,
      minNoticeMinutes: 1440,
      horizonMonths: 2,
      maxUpcomingPerClient: 3,
      defaultBufferMinutes: 15,
      cancellationPolicy: { afterBookingHours: 48, beforeAppointmentHours: 48, lateBehavior: 'block' },
      standbyRemoveBeforeHours: 48,
      maxActiveStandbyPerClient: 3,
      ownerHoldMinutes: 20,
      salonPhone: '(868) 752-3174',
      remindersEnabled: true,
      version: 2,
    })
    expect(await screen.findByText('Saved.')).toBeVisible()
  })

  it('39b: changed elsewhere keeps the edit until Reload; a refused phone is said under the phone', async () => {
    server.use(http.put(`${API}/admin/settings/booking`, () => HttpResponse.json({ error: { code: 'VERSION_CONFLICT', message: 'x' } }, { status: 409 })))
    const { user } = await openSettings()
    await user.selectOptions(field('Minimum notice'), '24 hours')
    await user.click(save())
    expect(await screen.findByText('Changed elsewhere. Reload to see the latest, then make your change again.')).toBeVisible()
    expect(field('Minimum notice')).toHaveDisplayValue('24 hours')
    await user.click(screen.getByRole('button', { name: 'Reload' }))
    await waitFor(() => expect(field('Minimum notice')).toHaveDisplayValue('12 hours'))

    server.use(
      http.put(`${API}/admin/settings/booking`, () =>
        HttpResponse.json(
          { error: { code: 'VALIDATION_FAILED', message: 'x', details: { fields: [{ location: 'body', path: 'salonPhone', message: 'must be a valid phone number' }] } } },
          { status: 400 },
        ),
      ),
    )
    const phone = screen.getByRole('textbox', { name: 'Salon phone' })
    await user.clear(phone)
    await user.type(phone, '12')
    await user.click(save())
    expect(await screen.findByText('Enter a phone number people can call.')).toBeVisible()
    expect(phone).toHaveAttribute('aria-invalid', 'true')
  })

  it("39c: the website's fixed wording is named beside Book ahead and Online cancelling", async () => {
    await openSettings()
    expect(screen.getByText("The website says “three months”. If you change this, ask for that wording to be updated too.")).toBeVisible()
    expect(
      screen.getByText('The website says “within 48 hours of booking, as long as your appointment is more than 2 days away”. If you change these, ask for that wording to be updated too.'),
    ).toBeVisible()
  })

  it('41c: an edit survives a look at another tab; Discard puts the saved settings back', async () => {
    const { user } = await openSettings()
    await user.selectOptions(field('Minimum notice'), '24 hours')
    expect(screen.getByText('Unsaved changes')).toBeVisible()
    await user.click(screen.getByRole('tab', { name: 'Closures' }))
    await user.click(screen.getByRole('tab', { name: 'Booking settings' }))
    expect(await screen.findByRole('combobox', { name: 'Minimum notice' })).toHaveDisplayValue('24 hours')
    await user.click(screen.getByRole('button', { name: 'Discard' }))
    expect(field('Minimum notice')).toHaveDisplayValue('12 hours')
    expect(within(screen.getByRole('tabpanel')).queryByText('Unsaved changes')).toBeNull()
  })
})

// Follow-up C (BE-C): booked appointments keep the cancelling rule they were booked under
describe('FE-ADM-57: the cancelling rule applies to new bookings', () => {
  it('Online cancelling says changes apply to new bookings only', async () => {
    await openSettings()
    const group = screen.getByRole('group', { name: 'Online cancelling' })
    expect(within(group).getByText('Changes apply to new bookings. Booked appointments keep the rule they were booked with.')).toBeInTheDocument()
  })
})

// Reminders plan, Task 3 (R-F)
describe('FE-ADM-61: the reminders switch', () => {
  it('shows the switch on with its sentence; turning it off pins Save, which sends remindersEnabled: false', async () => {
    const { user } = await openSettings()
    const group = screen.getByRole('group', { name: 'Reminders' })
    const toggle = within(group).getByRole('switch', { name: 'Email clients a reminder the day before' })
    expect(toggle).toBeChecked()
    expect(toggle).toHaveAccessibleDescription("At 10 AM, to clients with an email. Visits booked after that don't get one.")
    await user.click(toggle)
    expect(toggle).not.toBeChecked()
    expect(document.querySelector('.adm-savebar')).toHaveClass('adm-savebar--pinned')
    await user.click(save())
    await waitFor(() => expect(puts()).toHaveLength(1))
    expect(puts()[0].body).toMatchObject({ remindersEnabled: false, salonPhone: '(868) 752-3174', version: 2 })
  })

  it('an answer without the field shows the switch on', async () => {
    const { remindersEnabled: _, ...older } = bookingSettingsFixture()
    server.use(http.get(`${API}/admin/settings/booking`, () => HttpResponse.json(older)))
    await openSettings()
    expect(screen.getByRole('switch', { name: 'Email clients a reminder the day before' })).toBeChecked()
  })
})

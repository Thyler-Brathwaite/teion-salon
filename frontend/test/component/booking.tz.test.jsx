// FE-TZ-01: on a device in Tokyo every booking time still reads as Trinidad wall-clock time (UX-03).
import { screen, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { pinDate } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { appointmentFixture } from '../support/fixtures/appointments.js'
import { salonInstant } from '../support/fixtures/availability.js'
import { meAs } from '../support/fixtures/me.js'
import { renderApp } from '../support/renderApp.jsx'
import { API, server } from '../support/server.js'

const T1100 = salonInstant('2026-11-12', '11:00')
let previousTz
beforeAll(() => {
  previousTz = process.env.TZ
  process.env.TZ = 'Asia/Tokyo'
})
afterAll(() => {
  process.env.TZ = previousTz
})

beforeEach(() => {
  pinDate()
  setTestSession({ user: { id: 'user_new' } })
  server.use(http.get(`${API}/me`, () => HttpResponse.json(meAs('returning'))))
})
afterEach(() => vi.useRealTimers())

describe('FE-TZ-01 booking on a device in Tokyo', () => {
  it('the device zone really is Tokyo', () => {
    expect(new Date('2026-11-12T15:00:00Z').getHours()).toBe(0)
  })

  it('the calendar keeps 5 November as 5 November', async () => {
    renderApp('/book?service=svc-hair-styling')
    const cell = await screen.findByRole('button', { name: /, 5 November 2026\b/ })
    await vi.waitFor(() => expect(cell).toHaveAttribute('data-state', 'available'))
  })

  it('the times are Trinidad times', async () => {
    renderApp('/book?service=svc-hair-styling&date=2026-11-12')
    expect(await screen.findByRole('radio', { name: '10:30 AM' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: '3:30 PM' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Thursday 12 November' })).toBeVisible()
  })

  it('Check shows the Trinidad day and range', async () => {
    renderApp(`/book?service=svc-hair-styling&date=2026-11-12&time=${encodeURIComponent(T1100)}&step=check`)
    expect(await screen.findByText('Thursday 12 November')).toBeVisible()
    expect(screen.getByText('11:00 AM – 12:00 PM, Trinidad time')).toBeVisible()
  })

  it('Booked shows the Trinidad time and cancel deadline', async () => {
    server.use(http.get(`${API}/me/appointments/:id`, () => HttpResponse.json(appointmentFixture())))
    renderApp('/book/booked/appt-1')
    const main = within(await screen.findByRole('main'))
    expect(await main.findByText('Thu 12 November, 11:00 AM')).toBeVisible()
    expect(main.getByText(/You can cancel online until Wed 4 Nov, 8:00 AM\./)).toBeVisible()
  })
})

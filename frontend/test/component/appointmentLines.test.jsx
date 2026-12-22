// Pricing part 1, Task 12: the appointment pages and Booked show the services, the "From" price,
// "For" and "Your hair" (FE-APT-01..03); older appointments read as before.
import { screen, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pinDate } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { appointmentFixture, combinedFixture, consultForFixture, sewInFixture } from '../support/fixtures/appointments.js'
import { meAs } from '../support/fixtures/me.js'
import { renderApp } from '../support/renderApp.jsx'
import { API, server } from '../support/server.js'

let byId
beforeEach(() => {
  pinDate()
  setTestSession({ user: { id: 'user_ret' } })
  byId = {}
  server.use(
    http.get(`${API}/me`, () => HttpResponse.json(meAs('returning'))),
    http.get(`${API}/me/appointments/:id`, ({ params }) => HttpResponse.json(byId[params.id])),
  )
})
afterEach(() => vi.useRealTimers())

const open = async (a, path = `/account/appointments/${a.id}`) => {
  byId[a.id] = a
  renderApp(path)
  return screen.findAllByText((_, el) => el?.tagName === 'DT')
}
const row = (label) => screen.getByText(label, { selector: 'dt' }).closest('div')

describe('FE-APT-01: what a consultation is for', () => {
  it('shows the groups, the visit, and that Teion books it', async () => {
    await open(consultForFixture())
    expect(row('For')).toHaveTextContent('Hair extensions + Colour, in one visit')
    expect(row('For')).toHaveTextContent('Teion books the visit with you at the consultation')
  })

  it('"Not sure yet" alone', async () => {
    await open(consultForFixture({ groups: [], oneVisit: null, serviceId: null }))
    expect(row('For')).toHaveTextContent('Not sure yet')
  })
})

describe('FE-APT-02: the hair and several services', () => {
  it('a sew-in shows "Your hair: 4 bundles" and its "From" price', async () => {
    await open(sewInFixture())
    expect(row('Your hair')).toHaveTextContent('4 bundles')
    expect(row('Service')).toHaveTextContent('From TTD 700')
  })

  it('a visit Teion booked with two services names both and adds their prices', async () => {
    await open(combinedFixture())
    expect(screen.getByText('Sew-in with leave-out + Short hair colour')).toBeVisible()
    expect(row('Services')).toHaveTextContent('5 hours · From TTD 1,120')
  })
})

describe('FE-APT-03: older appointments, the list and Booked', () => {
  it('an old appointment has neither line and its fixed price', async () => {
    await open(appointmentFixture())
    expect(screen.queryByText('For', { selector: 'dt' })).toBeNull()
    expect(screen.queryByText('Your hair', { selector: 'dt' })).toBeNull()
    expect(row('Service')).toHaveTextContent('TTD 250')
    expect(row('Service')).not.toHaveTextContent('From')
  })

  it('account rows show "From TTD 700" for a new sew-in and "TTD 250" for an old one', async () => {
    server.use(http.get(`${API}/me/appointments`, () => HttpResponse.json({ data: [appointmentFixture(), sewInFixture({ startAt: '2026-11-13T13:00:00.000Z' })], nextCursor: null })))
    renderApp('/account/appointments')
    expect(await screen.findByText('Sew-in with leave-out · 2 hours · From TTD 700')).toBeVisible()
    expect(screen.getByText('Hair Styling · 1 hour · TTD 250')).toBeVisible()
  })

  it('the Booked page shows the For line on a consultation', async () => {
    await open(consultForFixture(), '/book/booked/appt-consult')
    expect(within(row('For')).getByText('Hair extensions + Colour, in one visit')).toBeVisible()
  })
})

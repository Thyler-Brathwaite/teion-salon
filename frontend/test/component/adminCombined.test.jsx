// Pricing part 1, Task 14: Teion's Book sheet with several services and a length he sets, and the
// admin screens' lines for them (FE-ADM-42..45, P1-I, P1-J).
import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADMIN_NOW, APPTS, adminServicesFixture } from '../support/fixtures/admin.js'
import { meFixture } from '../support/fixtures/me.js'
import { teionServicesFixture } from '../support/fixtures/services.js'
import { pinDate } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { renderApp } from '../support/renderApp.jsx'
import { API, apiCalls, server } from '../support/server.js'
import { setWide } from '../support/viewport.js'

// Teion's list in the owner's shape (toAdminService)
const adminTeion = () => ({
  data: teionServicesFixture().data.map((s, i) => ({ ...s, slug: s.id.slice(4), bufferAfterMinutes: s.kind === 'consultation' ? 10 : 15, active: true, archivedAt: null, displayOrder: i + 1, version: 1 })),
})
const sheet = () => screen.getByRole('dialog', { name: 'Book an appointment' })
const inSheet = () => within(sheet())
const posts = () => apiCalls.filter((c) => c.method === 'POST' && c.path === '/api/v1/admin/appointments')
const dayCalls = () => apiCalls.filter((c) => c.path === '/api/v1/admin/availability/day')

beforeEach(() => {
  setTestSession({ user: { id: 'user_owner' } })
  server.use(
    http.get(`${API}/me`, () => HttpResponse.json(meFixture({ isOwner: true }))),
    http.get(`${API}/admin/services`, () => HttpResponse.json(adminTeion())),
  )
  setWide()
  pinDate(ADMIN_NOW)
})
afterEach(() => vi.useRealTimers())

async function openForRia() {
  const app = renderApp('/admin')
  await screen.findByRole('list', { name: 'The chair, in time order' })
  await app.user.click(screen.getByRole('button', { name: 'Book' }))
  await app.user.type(inSheet().getByRole('combobox', { name: "Who's calling?" }), 'Ria')
  await app.user.click(await inSheet().findByRole('option', { name: /^Ria Baptiste/ }))
  return app
}
const tick = (user, name) => user.click(inSheet().getByRole('checkbox', { name: new RegExp(`^${name} ·`) }))

describe('FE-ADM-42: up to four services', () => {
  it('grouped as the list, the fifth disabled; the total in each form', async () => {
    const { user } = await openForRia()
    const list = await inSheet().findByRole('group', { name: 'Services (up to 4)' })
    expect(within(list).getByText('Colour')).toBeVisible()
    await tick(user, 'Sew-in with leave-out')
    await tick(user, 'Short hair colour')
    expect(inSheet().getByText('From TTD 1,120')).toBeVisible()
    await tick(user, 'Balayage')
    expect(inSheet().getByText('From TTD 1,120 · + price at consultation')).toBeVisible()
    await tick(user, 'Short cut and style')
    const fifth = inSheet().getByRole('checkbox', { name: /^Keratin, medium length ·/ })
    expect(fifth).toBeDisabled()
    expect(inSheet().getByText('Up to 4 services')).toBeVisible()
  })

  it('with balayage alone beside a sew-in: "From TTD 700 · + price at consultation"', async () => {
    const { user } = await openForRia()
    await inSheet().findByRole('group', { name: 'Services (up to 4)' })
    await tick(user, 'Sew-in with leave-out')
    await tick(user, 'Balayage')
    expect(inSheet().getByText('From TTD 700 · + price at consultation')).toBeVisible()
  })
})

describe('FE-ADM-43 and FE-ADM-44: the length and Book', () => {
  it('the length starts at the sum, steps by 15 minutes, and the times follow it; Book sends the services and the length', async () => {
    const { user } = await openForRia()
    await inSheet().findByRole('group', { name: 'Services (up to 4)' })
    await tick(user, 'Sew-in with leave-out')
    await tick(user, 'Short hair colour')
    await user.click(inSheet().getByRole('button', { name: 'Continue' }))
    const length = await inSheet().findByRole('group', { name: 'Length' })
    expect(length).toHaveTextContent('5 hours')
    expect(length).toHaveTextContent('Holds 5 hours plus a 15-minute gap')
    await user.click(within(length).getByRole('button', { name: 'Longer by 15 minutes' }))
    expect(length).toHaveTextContent('5 hours 15 minutes')
    await user.click(within(length).getByRole('button', { name: 'Shorter by 15 minutes' }))
    await user.click(within(length).getByRole('button', { name: 'Shorter by 15 minutes' }))
    expect(length).toHaveTextContent('4 hours 45 minutes')
    await user.click(inSheet().getByRole('button', { name: 'Pick a day' }))
    await user.click(inSheet().getByRole('button', { name: /, 6 November 2026\b/ }))
    await inSheet().findByRole('radiogroup', { name: 'Times on Fri 6 Nov · Trinidad time' })
    await waitFor(() => expect(dayCalls().at(-1).query).toEqual({ serviceIds: 'svc-sew-in-leave-out,svc-colour-short', date: '2026-11-06', lengthMinutes: '285' }))
    await user.click(within(length).getByRole('button', { name: 'Longer by 15 minutes' }))
    // Back at the sum: the day view is asked with no length, as the server will be
    await waitFor(() => expect(dayCalls().at(-1).query).toEqual({ serviceIds: 'svc-sew-in-leave-out,svc-colour-short', date: '2026-11-06' }))
    const times = inSheet().getByRole('radiogroup', { name: 'Times on Fri 6 Nov · Trinidad time' })
    const free = within(times).getAllByRole('radio').find((r) => !r.disabled && /^\d{1,2}:\d{2} [AP]M$/.test(r.getAttribute('aria-label')))
    await user.click(free)
    await user.click(inSheet().getByRole('button', { name: 'Book' }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0].body).toMatchObject({ clientId: 'client-ria', serviceIds: ['svc-sew-in-leave-out', 'svc-colour-short'] })
    // 300 is the sum: Teion moved it back, so no length is sent
    expect(posts()[0].body).not.toHaveProperty('lengthMinutes')
    expect(posts()[0].body).not.toHaveProperty('serviceId')
  })

  // Fresh review, Important 1: the consultation's 20 minutes put the sum off the 15-minute grid
  it('with a consultation the sum is off the grid: the steps snap to quarter hours and the gap shown ends the block on the grid', async () => {
    const { user } = await openForRia()
    await inSheet().findByRole('group', { name: 'Services (up to 4)' })
    await tick(user, 'Consultation')
    await tick(user, 'Short cut and style')
    await user.click(inSheet().getByRole('button', { name: 'Continue' }))
    const length = await inSheet().findByRole('group', { name: 'Length' })
    // 140 minutes, then 15 grows to 25 so the block ends on a quarter hour
    expect(length).toHaveTextContent('Holds 2 hours 20 minutes plus a 25-minute gap')
    await user.click(within(length).getByRole('button', { name: 'Shorter by 15 minutes' }))
    expect(length).toHaveTextContent('Holds 2 hours 15 minutes plus a 15-minute gap')
    await user.click(within(length).getByRole('button', { name: 'Longer by 15 minutes' }))
    expect(length).toHaveTextContent('Holds 2 hours 30 minutes plus a 15-minute gap')
    await user.click(inSheet().getByRole('button', { name: 'Pick a day' }))
    await user.click(inSheet().getByRole('button', { name: /, 6 November 2026\b/ }))
    await waitFor(() => expect(dayCalls().at(-1).query).toMatchObject({ lengthMinutes: '150' }))
  })

  it('a changed length is sent; one service still sends serviceId; a 422 OUTSIDE_OPENING_HOURS shows the reason box', async () => {
    server.use(http.post(`${API}/admin/appointments`, () => HttpResponse.json({ error: { code: 'OUTSIDE_OPENING_HOURS' } }, { status: 422 })))
    const { user } = await openForRia()
    await inSheet().findByRole('group', { name: 'Services (up to 4)' })
    await tick(user, 'Wedding styling at your home')
    await user.click(inSheet().getByRole('button', { name: 'Continue' }))
    const length = await inSheet().findByRole('group', { name: 'Length' })
    for (let i = 0; i < 8; i += 1) await user.click(within(length).getByRole('button', { name: 'Longer by 15 minutes' }))
    const openings = await inSheet().findByRole('list', { name: 'Next openings' })
    await user.click(within(openings).getAllByRole('button')[0])
    await user.click(inSheet().getByRole('button', { name: 'Book' }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0].body).toMatchObject({ serviceId: 'svc-wedding-home', lengthMinutes: 360 })
    expect(await inSheet().findByLabelText('Reason')).toBeVisible()
  })
})

describe('FE-ADM-45: the lines on admin screens', () => {
  const combined = () => ({
    ...APPTS.ria(),
    id: 'appt-combined',
    services: [
      { id: 'svc-sew-in-leave-out', name: 'Sew-in with leave-out', durationMinutes: 120, priceCents: 70000, currency: 'TTD', kind: 'service', group: 'extensions', priceType: 'from', shortestMinutes: null },
      { id: 'svc-colour-short', name: 'Short hair colour', durationMinutes: 180, priceCents: 42000, currency: 'TTD', kind: 'service', group: 'colour', priceType: 'from', shortestMinutes: 120 },
    ],
    lengthMinutes: 240,
    lengthSetByOwner: true,
    hair: { bundles: 4 },
    consultFor: null,
  })
  const consult = () => ({ ...APPTS.ria(), id: 'appt-consult-for', services: [APPTS.ria().service], consultFor: { groups: ['extensions', 'colour'], oneVisit: 'yes', serviceId: null }, hair: null, lengthMinutes: 60, lengthSetByOwner: false })

  it('the detail shows both services, the length Teion set and the hair', async () => {
    server.use(http.get(`${API}/admin/appointments/appt-combined`, () => HttpResponse.json(combined())))
    renderApp('/admin/appointments/appt-combined')
    expect(await screen.findByText('Sew-in with leave-out + Short hair colour')).toBeVisible()
    expect(screen.getByText('Length: 4 hours (set by you)')).toBeVisible()
    expect(screen.getByText('From TTD 1,120')).toBeVisible()
    expect(screen.getByText('Your hair: 4 bundles')).toBeVisible()
  })

  it('a consultation shows what it is for', async () => {
    server.use(http.get(`${API}/admin/appointments/appt-consult-for`, () => HttpResponse.json(consult())))
    renderApp('/admin/appointments/appt-consult-for')
    expect(await screen.findByText('For: Hair extensions + Colour, in one visit')).toBeVisible()
  })

  it('an old-shape appointment shows as today', async () => {
    renderApp('/admin/appointments/appt-ria')
    const name = APPTS.ria().service.name
    expect((await screen.findAllByText(name)).length).toBeGreaterThan(0)
    expect(screen.queryByText(/^Length:/)).toBeNull()
    expect(screen.queryByText(/^For:/)).toBeNull()
    expect(screen.queryByText(/^Your hair:/)).toBeNull()
  })

  it("Today's chair names both services", async () => {
    server.use(
      http.get(`${API}/admin/appointments`, ({ request }) => {
        const q = new URL(request.url).searchParams
        if (q.get('from') && q.get('from') === q.get('to')) return HttpResponse.json({ data: [combined()], nextCursor: null })
        return HttpResponse.json({ data: [], nextCursor: null })
      }),
    )
    renderApp('/admin')
    const chair = await screen.findByRole('list', { name: 'The chair, in time order' })
    expect(await within(chair).findByText('Sew-in with leave-out + Short hair colour')).toBeVisible()
  })
})

// ---- Pricing part 2, Task 7 (a part 1 leftover) ----
describe('FE-ADM-44b: a single-service reschedule keeps the length it holds', () => {
  it('asks the day view for the held length when the service has changed since', async () => {
    // Hair Care is 45 minutes today; this appointment was booked when it took 75, and its snapshot says so
    const appt = APPTS.keishaTomorrow()
    const booked = { ...appt.service, durationMinutes: 75 }
    const held = { ...appt, service: booked, services: [booked], lengthMinutes: 75, lengthSetByOwner: false, endAt: new Date(Date.parse(appt.startAt) + 75 * 60_000).toISOString() }
    // The sheet reads today's services from the admin list (the old placeholders: Hair Care is 45 there)
    server.use(http.get(`${API}/admin/services`, () => HttpResponse.json(adminServicesFixture())))
    server.use(http.get(`${API}/admin/appointments/${appt.id}`, () => HttpResponse.json(held)))
    const { user } = renderApp(`/admin/appointments/${appt.id}`)
    await user.click(await screen.findByRole('button', { name: 'Reschedule' }))
    // The times offered (next openings, then a day) are asked for with the held length
    const reads = () => apiCalls.filter((c) => /\/admin\/availability\/(day|next)$/.test(c.path))
    await waitFor(() => expect(reads().length).toBeGreaterThan(0))
    expect(reads().every((c) => c.query.lengthMinutes === '75')).toBe(true)
  })
})

// ---- Pricing part 2, Task 6: the sheet's finished look, and Book their visit (P2-K, P2-L) ----
describe('FE-ADM-53: the service step reads as the Services screen', () => {
  it('group headings in order; each row a name and its time and price; total and holds in one line', async () => {
    const { user } = await openForRia()
    const list = await inSheet().findByRole('group', { name: 'Services (up to 4)' })
    const headings = [...list.querySelectorAll('.book-service-group-name')].map((h) => h.textContent)
    expect(headings).toEqual(['Hair extensions', 'Colour', 'Relaxer', 'Keratin', 'Cutting', 'Pixie cut and relaxer', 'Weddings', 'Consultation'])
    const row = inSheet().getByRole('checkbox', { name: /^Sew-in with leave-out ·/ }).closest('label')
    expect(row.querySelector('.book-service-name')).toHaveTextContent('Sew-in with leave-out')
    expect(row.querySelector('.book-service-meta')).toHaveTextContent('2 hours · From TTD 700')
    await tick(user, 'Sew-in with leave-out')
    await tick(user, 'Short hair colour')
    const total = inSheet().getByText('From TTD 1,120').closest('.book-total-line')
    expect(total).toHaveTextContent('From TTD 1,120Holds 5 hours plus a 15-minute gap')
    // The line sits right above Continue
    expect(total.nextElementSibling).toBe(inSheet().getByRole('button', { name: 'Continue' }))
  })
})

describe('FE-ADM-54: the length buttons', () => {
  it('are named by what they do and draw their marks (no text glyphs)', async () => {
    const { user } = await openForRia()
    await inSheet().findByRole('group', { name: 'Services (up to 4)' })
    await tick(user, 'Sew-in with leave-out')
    await user.click(inSheet().getByRole('button', { name: 'Continue' }))
    for (const name of ['Shorter by 15 minutes', 'Longer by 15 minutes']) {
      const button = inSheet().getByRole('button', { name })
      expect(button).toHaveClass('book-length-step')
      expect(button.textContent).toBe('')
      expect(button.querySelector('.book-length-mark[aria-hidden="true"]')).not.toBeNull()
    }
  })
})

describe('FE-ADM-55: Book their visit', () => {
  const consultation = (extra = {}) => ({
    ...APPTS.ria(),
    id: 'appt-consult-done',
    status: 'completed',
    service: { ...APPTS.ria().service, id: 'svc-consultation', name: 'Consultation', kind: 'consultation' },
    services: [{ ...APPTS.ria().service, id: 'svc-consultation', name: 'Consultation', kind: 'consultation' }],
    consultFor: { groups: ['colour'], serviceId: 'svc-balayage', oneVisit: null },
    hair: null,
    lengthMinutes: 20,
    lengthSetByOwner: false,
    ...extra,
  })
  const show = (appt) => {
    server.use(http.get(`${API}/admin/appointments/${appt.id}`, () => HttpResponse.json(appt)))
    return renderApp(`/admin/appointments/${appt.id}`)
  }

  it('opens the Book sheet for that client, at the services, with Balayage ticked', async () => {
    const { user } = show(consultation())
    await user.click(await screen.findByRole('button', { name: 'Book their visit' }))
    const list = await inSheet().findByRole('group', { name: 'Services (up to 4)' })
    expect(inSheet().getByText(/Ria Baptiste/)).toBeInTheDocument()
    expect(within(list).getByRole('checkbox', { name: /^Balayage ·/ })).toBeChecked()
    expect(within(list).getAllByRole('checkbox').filter((c) => c.checked)).toHaveLength(1)
  })

  it('a half-finished booking left in the sheet does not carry into it (final review, Important 4)', async () => {
    const { user, router } = await openForRia()
    await tick(user, 'Sew-in with leave-out')
    await user.click(inSheet().getByRole('button', { name: 'Continue' }))
    await inSheet().findByRole('group', { name: 'Length' })
    await user.click(inSheet().getByRole('button', { name: 'Close' }))
    const appt = consultation()
    server.use(http.get(`${API}/admin/appointments/${appt.id}`, () => HttpResponse.json(appt)))
    await router.navigate(`/admin/appointments/${appt.id}`)
    await user.click(await screen.findByRole('button', { name: 'Book their visit' }))
    const list = await inSheet().findByRole('group', { name: 'Services (up to 4)' })
    expect(within(list).getAllByRole('checkbox').filter((c) => c.checked).map((c) => c.closest('label').querySelector('.book-service-name').textContent)).toEqual(['Balayage'])
  })

  it('without a service nothing is ticked', async () => {
    const { user } = show(consultation({ consultFor: { groups: [], serviceId: null, oneVisit: null } }))
    await user.click(await screen.findByRole('button', { name: 'Book their visit' }))
    const list = await inSheet().findByRole('group', { name: 'Services (up to 4)' })
    expect(within(list).getAllByRole('checkbox').filter((c) => c.checked)).toHaveLength(0)
  })

  it('is not offered on a confirmed or no-show consultation, nor on a service appointment', async () => {
    show(consultation({ id: 'appt-noshow', status: 'no_show' }))
    expect(await screen.findByText(/No-show|No show/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Book their visit' })).toBeNull()
    document.body.innerHTML = ''
    show({ ...APPTS.ria(), id: 'appt-done-service', status: 'completed' })
    expect(await screen.findByText(/Completed/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Book their visit' })).toBeNull()
  })
})

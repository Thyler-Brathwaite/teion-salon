// F5 Task 5: the standby list (FE-SBY-01..08; F5-M..P).
import { act, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pinDate } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { meAs } from '../support/fixtures/me.js'
import { removeAtFor, standbyFixture } from '../support/fixtures/standby.js'
import { renderApp } from '../support/renderApp.jsx'
import { API, server } from '../support/server.js'

const UUID = /^[0-9a-f-]{36}$/
let me
let entries
let posts
let deletes
beforeEach(() => {
  pinDate()
  setTestSession({ user: { id: 'user_new' } })
  me = meAs('returning')
  entries = []
  posts = []
  deletes = []
  server.use(
    http.get(`${API}/me`, () => HttpResponse.json(me)),
    http.get(`${API}/me/standby`, () => HttpResponse.json({ data: entries })),
  )
})
afterEach(() => vi.useRealTimers())

// POST /me/standby answers `reply(body)`; 'ok' adds the entry to the list.
function joinReplies(reply = 'ok') {
  server.use(
    http.post(`${API}/me/standby`, async ({ request }) => {
      const body = await request.json()
      posts.push({ body, key: request.headers.get('Idempotency-Key') })
      if (reply === 'ok') {
        const entry = standbyFixture({
          id: `sby-${posts.length + 1}`,
          serviceId: body.serviceId,
          serviceName: 'Wig Installation',
          preferredDate: body.preferredDate,
          partOfDay: body.partOfDay ?? 'any',
          removeAt: removeAtFor(body.preferredDate),
        })
        entries = [...entries, entry]
        return HttpResponse.json(entry, { status: 201 })
      }
      return HttpResponse.json({ error: { code: reply.code, message: reply.message ?? 'Refused.', details: reply.details } }, { status: reply.status })
    }),
  )
}

const form = () => screen.getByRole('form', { name: 'Join the list' })
const fill = async (user, { service, date }) => {
  if (service) await user.selectOptions(within(form()).getByLabelText('Service'), service)
  if (date) {
    const input = within(form()).getByLabelText("Day you'd like")
    await user.clear(input)
    await user.type(input, date)
  }
}
const join = (user) => user.click(within(form()).getByRole('button', { name: 'Join standby' }))

describe('FE-SBY-01 the list', () => {
  it('shows the service, the day and the removal time from the server', async () => {
    entries = [standbyFixture()]
    renderApp('/account/standby')
    expect(await screen.findByText('Hair Color · Mon 16 Nov')).toBeVisible()
    expect(screen.getByText('On the list until the end of Fri 13 Nov')).toBeVisible()
    expect(screen.getByRole('heading', { level: 1, name: 'Standby list' })).toBeVisible()
    // The mockup's band; the 2-day rule is said once, above the form (critique, F5 Task 7)
    expect(screen.getByText('Teion calls standby clients when a time opens up.')).toBeVisible()
    expect(screen.getAllByText(/leave the list automatically/)).toHaveLength(1)
  })

  it('an entry without a usable removeAt still shows, without the line (an older backend; no crash)', async () => {
    entries = [standbyFixture({ removeAt: undefined }), standbyFixture({ id: 'sby-2', preferredDate: '2026-11-18', removeAt: 'nonsense' })]
    renderApp('/account/standby')
    expect(await screen.findByText('Hair Color · Mon 16 Nov')).toBeVisible()
    expect(screen.getByText('Hair Color · Wed 18 Nov')).toBeVisible()
    expect(screen.queryByText(/On the list until/)).toBeNull()
  })

  it('an empty list says so', async () => {
    renderApp('/account/standby')
    expect(await screen.findByText("You're not on the standby list.")).toBeVisible()
  })
})

describe('FE-SBY-02 joining', () => {
  it('offers the services only, bounded dates, and adds the entry', async () => {
    joinReplies('ok')
    const { user } = renderApp('/account/standby')
    await screen.findByText("You're not on the standby list.")
    const select = await within(form()).findByLabelText('Service')
    await waitFor(() => expect(within(select).getAllByRole('option').length).toBeGreaterThan(1))
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).not.toContain('Consultation')
    const date = within(form()).getByLabelText("Day you'd like")
    expect(date).toHaveAttribute('min', '2026-11-05')
    expect(date).toHaveAttribute('max', '2027-02-02')
    await fill(user, { service: 'svc-wig-installation', date: '2026-11-28' })
    await join(user)
    expect(await screen.findByText('Wig Installation · Sat 28 Nov')).toBeVisible()
    expect(posts).toEqual([{ body: { serviceId: 'svc-wig-installation', preferredDate: '2026-11-28', partOfDay: 'any' }, key: expect.stringMatching(UUID) }])
    expect(await screen.findByText("You're on the standby list for Sat 28 Nov.")).toBeInTheDocument()
    expect(within(form()).getByLabelText('Service')).toHaveValue('')
    expect(within(form()).getByLabelText("Day you'd like")).toHaveValue('')
    expect(screen.getByText(/^1 of 3 used\./)).toBeVisible()
  })

  // Step D, idea 18: the part of the day (Any time unless chosen), sent with the entry and shown on it
  it('FE-SBY-09: asks for a part of the day, Any time by default, and shows it on the entry', async () => {
    joinReplies('ok')
    const { user } = renderApp('/account/standby')
    await screen.findByText("You're not on the standby list.")
    const group = within(form()).getByRole('radiogroup', { name: 'Part of the day' })
    expect(within(group).getAllByRole('radio').map((r) => r.closest('label').textContent)).toEqual(['Any time', 'Morning (before 12)', 'Afternoon (from 12)'])
    expect(within(group).getByRole('radio', { name: 'Any time' })).toBeChecked()
    await fill(user, { service: 'svc-wig-installation', date: '2026-11-28' })
    await user.click(within(group).getByRole('radio', { name: 'Morning (before 12)' }))
    await join(user)
    expect(await screen.findByText('Wig Installation · Sat 28 Nov')).toBeVisible()
    expect(posts[0].body.partOfDay).toBe('morning')
    expect(screen.getByText('Mornings')).toBeVisible()
    // the form is ready for the next entry
    expect(within(form()).getByRole('radio', { name: 'Any time' })).toBeChecked()
  })

  it('FE-SBY-09: an entry from before parts of the day reads Any time', async () => {
    entries = [standbyFixture()]
    renderApp('/account/standby')
    expect(await screen.findByText('Hair Color · Mon 16 Nov')).toBeVisible()
    expect(screen.getByText('Any time of day')).toBeVisible()
  })

  it('FE-SBY-02b: the link from booking prefills the form; a bad link prefills nothing (Review Focus 2)', async () => {
    renderApp('/account/standby?service=svc-wig-installation&date=2026-11-28')
    await waitFor(() => expect(within(form()).getByLabelText('Service')).toHaveValue('svc-wig-installation'))
    expect(within(form()).getByLabelText("Day you'd like")).toHaveValue('2026-11-28')
  })

  it('FE-SBY-02b: an unknown service and a past day are dropped', async () => {
    renderApp('/account/standby?service=nope&date=2026-11-01')
    await screen.findByText("You're not on the standby list.")
    await waitFor(() => expect(within(form()).getAllByRole('option').length).toBeGreaterThan(1))
    expect(within(form()).getByLabelText('Service')).toHaveValue('')
    expect(within(form()).getByLabelText("Day you'd like")).toHaveValue('')
  })

  it('FE-SBY-02c: no service, no day or a day out of range are stopped (Review Focus 5)', async () => {
    joinReplies('ok')
    const { user } = renderApp('/account/standby')
    await screen.findByText("You're not on the standby list.")
    await join(user)
    expect(within(form()).getByLabelText('Service')).toHaveAccessibleDescription('Choose a service')
    expect(within(form()).getByText('Choose a day from Thu 5 Nov to Tue 2 Feb')).toBeVisible()
    await fill(user, { service: 'svc-wig-installation', date: '2026-11-04' })
    await join(user)
    expect(within(form()).getByText('Choose a day from Thu 5 Nov to Tue 2 Feb')).toBeVisible()
    expect(posts).toHaveLength(0)
  })
})

describe('join refusals', () => {
  it('FE-SBY-03: too late', async () => {
    joinReplies({ status: 422, code: 'STANDBY_TOO_LATE' })
    const { user } = renderApp('/account/standby')
    await screen.findByText("You're not on the standby list.")
    await fill(user, { service: 'svc-wig-installation', date: '2026-11-05' })
    await join(user)
    const text = await screen.findByText(/That day is less than 2 days away\. Book directly or call/)
    expect(within(text).getByRole('link', { name: '(868) 752-3174' })).toHaveAttribute('href', 'tel:+18687523174')
    expect(screen.getByRole('link', { name: 'See open times' })).toHaveAttribute('href', '/book?service=svc-wig-installation')
  })

  // Follow-up D (BE-G): no standby on a day the salon is closed all day
  it('FE-SBY-10: a closed day says so', async () => {
    joinReplies({ status: 422, code: 'DAY_CLOSED', message: "Teion's Salon is closed that day. Choose another day." })
    const { user } = renderApp('/account/standby')
    await screen.findByText("You're not on the standby list.")
    await fill(user, { service: 'svc-wig-installation', date: '2026-11-05' })
    await join(user)
    expect(await screen.findByText("Teion's Salon is closed that day. Choose another day.")).toBeVisible()
  })

  it('FE-SBY-04: already on the list for that day; Show it focuses the entry', async () => {
    entries = [standbyFixture()]
    joinReplies({ status: 409, code: 'STANDBY_EXISTS' })
    const { user } = renderApp('/account/standby')
    await screen.findByText('Hair Color · Mon 16 Nov')
    await fill(user, { service: 'svc-hair-color', date: '2026-11-16' })
    await join(user)
    expect(await screen.findByText("You're already on the list for that day.")).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Show it' }))
    expect(screen.getByText('Hair Color · Mon 16 Nov').closest('li')).toHaveFocus()
  })

  it('FE-SBY-04: the limit', async () => {
    joinReplies({ status: 409, code: 'LIMIT_REACHED', details: { limit: 'max_standby' } })
    const { user } = renderApp('/account/standby')
    await screen.findByText("You're not on the standby list.")
    await fill(user, { service: 'svc-wig-installation', date: '2026-11-28' })
    await join(user)
    expect(await screen.findByText("You're on the list 3 times, the most allowed.")).toBeVisible()
  })

  it('FE-SBY-08: a 403 shows its message and asks /me again', async () => {
    let meCalls = 0
    server.use(http.get(`${API}/me`, () => {
      meCalls += 1
      return HttpResponse.json(me)
    }))
    joinReplies({ status: 403, code: 'CLIENT_NOT_APPROVED', message: 'Your account is not approved for booking yet.' })
    const { user } = renderApp('/account/standby')
    await screen.findByText("You're not on the standby list.")
    const before = meCalls
    await fill(user, { service: 'svc-wig-installation', date: '2026-11-28' })
    await join(user)
    expect(await screen.findByText('Your account is not approved for booking yet.')).toBeVisible()
    await waitFor(() => expect(meCalls).toBeGreaterThan(before))
  })
})

describe('FE-SBY-05 the limit of 3', () => {
  it('disables the form and says why', async () => {
    entries = ['2026-11-16', '2026-11-18', '2026-11-20'].map((d, i) => standbyFixture({ id: `sby-${i}`, preferredDate: d, removeAt: removeAtFor(d) }))
    renderApp('/account/standby')
    expect(await screen.findByText("You're on the list 3 times, the most allowed. Leave one to add another.")).toBeVisible()
    expect(within(form()).getByLabelText('Service')).toBeDisabled()
    expect(within(form()).getByLabelText("Day you'd like")).toBeDisabled()
    expect(within(form()).getByRole('button', { name: 'Join standby' })).toBeDisabled()
  })
})

describe('FE-SBY-06 leaving', () => {
  beforeEach(() => {
    entries = [standbyFixture()]
    server.use(
      http.delete(`${API}/me/standby/:id`, ({ params }) => {
        deletes.push(params.id)
        entries = entries.filter((e) => e.id !== params.id)
        return new HttpResponse(null, { status: 204 })
      }),
    )
  })

  it('asks first; Stay sends nothing; Leave removes it and moves focus to the heading', async () => {
    const { user } = renderApp('/account/standby')
    await user.click(await screen.findByRole('button', { name: 'Leave list' }))
    expect(screen.getByText('Leave the list for Hair Color on Mon 16 Nov?')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Stay on the list' }))
    expect(deletes).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Leave list' }))
    await user.click(screen.getByRole('button', { name: 'Leave' }))
    expect(await screen.findByText("You're not on the standby list.")).toBeVisible()
    expect(deletes).toEqual(['sby-1'])
    expect(await screen.findByText("You've left the standby list for Mon 16 Nov.")).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Your standby list' })).toHaveFocus())
  })

  it('a 404 says it had already left and refreshes', async () => {
    server.use(http.delete(`${API}/me/standby/:id`, () => {
      entries = []
      return HttpResponse.json({ error: { code: 'NOT_FOUND', message: 'Not found.' } }, { status: 404 })
    }))
    const { user } = renderApp('/account/standby')
    await user.click(await screen.findByRole('button', { name: 'Leave list' }))
    await user.click(screen.getByRole('button', { name: 'Leave' }))
    expect(await screen.findByText('That entry had already left the list.')).toBeVisible()
    expect(await screen.findByText("You're not on the standby list.")).toBeVisible()
  })
})

describe('FE-SBY-07 expiry is the server’s', () => {
  it('an entry stays while the server returns it, and goes when it stops', async () => {
    entries = [standbyFixture()]
    vi.setSystemTime(new Date('2026-11-15T12:00:00Z'))
    const { queryClient } = renderApp('/account/standby')
    expect(await screen.findByText('Hair Color · Mon 16 Nov')).toBeVisible()
    entries = []
    await act(() => queryClient.invalidateQueries({ queryKey: ['me', 'standby'] }))
    expect(await screen.findByText("You're not on the standby list.")).toBeVisible()
  })
})

describe('FE-SBY-08 who sees the form (F5-P)', () => {
  it.each(['pending', 'suspended', 'rejected'])('%s: no form, a reason', async (state) => {
    me = meAs(state)
    renderApp('/account/standby')
    expect(await screen.findByText('You can join the standby list once your account is approved.')).toBeVisible()
    expect(screen.queryByRole('form', { name: 'Join the list' })).toBeNull()
  })

  it.each(['windowClosed', 'limitUpcoming'])('%s: the form', async (state) => {
    me = meAs(state)
    renderApp('/account/standby')
    expect(await screen.findByRole('form', { name: 'Join the list' })).toBeVisible()
  })
})

// Pricing part 1, Task 11: the hair questions, the note for every service, and "What's it for?"
// on Check (FE-HAIR-01..04, FE-CNS-10..12).
import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pinDate } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { appointmentFixture } from '../support/fixtures/appointments.js'
import { salonInstant } from '../support/fixtures/availability.js'
import { meAs } from '../support/fixtures/me.js'
import { teionServicesFixture } from '../support/fixtures/services.js'
import { renderApp } from '../support/renderApp.jsx'
import { API, server } from '../support/server.js'
import { setPhone } from '../support/viewport.js'

const T1100 = salonInstant('2026-11-12', '11:00')
const check = (service, extra = '') => `/book?service=${service}&date=2026-11-12&time=${encodeURIComponent(T1100)}&step=check${extra}`
let posts

beforeEach(() => {
  pinDate()
  setPhone()
  setTestSession({ user: { id: 'user_ret' } })
  posts = []
  server.use(
    http.get(`${API}/me`, () => HttpResponse.json(meAs('returning'))),
    http.get(`${API}/services`, () => HttpResponse.json(teionServicesFixture())),
    http.post(`${API}/me/appointments`, async ({ request }) => {
      posts.push({ body: await request.json(), key: request.headers.get('Idempotency-Key') })
      return HttpResponse.json(appointmentFixture(), { status: 201 })
    }),
  )
})
afterEach(() => vi.useRealTimers())

const bookButton = () => screen.findByRole('button', { name: 'Book appointment' })

describe('FE-HAIR-01: a hair question', () => {
  it('a sew-in asks how many bundles, with nothing chosen; a wig asks nothing', async () => {
    renderApp(check('svc-sew-in-leave-out'))
    const group = await screen.findByRole('radiogroup', { name: 'How many bundles?' })
    expect(within(group).getByText('Each bundle after 3 is +TTD 100')).toBeVisible()
    const radios = within(group).getAllByRole('radio')
    expect(radios.map((r) => r.closest('label').textContent)).toEqual(['3 (included)', '4', '5', '6 or more'])
    expect(radios.every((r) => !r.checked)).toBe(true)
  })

  it('a wig asks nothing', async () => {
    renderApp(check('svc-wig-installation'))
    await bookButton()
    expect(screen.queryByRole('radiogroup')).toBeNull()
  })

  it('Book with it unanswered says "Choose one.", moves focus to its first choice and sends nothing', async () => {
    const { user } = renderApp(check('svc-sew-in-leave-out'))
    await user.click(await bookButton())
    const group = screen.getByRole('radiogroup', { name: 'How many bundles?' })
    expect(within(group).getByText('Choose one.')).toBeVisible()
    await waitFor(() => expect(within(group).getAllByRole('radio')[0]).toHaveFocus())
    expect(posts).toEqual([])
  })
})

describe('FE-HAIR-02: the answers in the body', () => {
  it('"6 or more" sends bundles: 6', async () => {
    const { user } = renderApp(check('svc-sew-in-leave-out'))
    await user.click(await screen.findByRole('radio', { name: '6 or more' }))
    await user.click(await bookButton())
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0].body).toEqual({ serviceId: 'svc-sew-in-leave-out', startAt: T1100, hair: { bundles: 6 } })
  })

  it('keratin sends its thickness; a changed answer after a failure is a new key', async () => {
    let fail = true
    server.use(
      http.post(`${API}/me/appointments`, async ({ request }) => {
        posts.push({ body: await request.json(), key: request.headers.get('Idempotency-Key') })
        if (fail) return HttpResponse.json({ error: { code: 'SLOT_UNAVAILABLE' } }, { status: 409 })
        return HttpResponse.json(appointmentFixture(), { status: 201 })
      }),
    )
    const { user } = renderApp(check('svc-keratin-medium'))
    const thickness = await screen.findByRole('radiogroup', { name: 'Hair thickness' })
    await user.click(within(thickness).getByRole('radio', { name: 'Thick' }))
    await user.click(await bookButton())
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0].body.hair).toEqual({ thickness: 'thick' })
    // Back on Check with another answer
    fail = false
    const { user: u2 } = renderApp(check('svc-keratin-medium'))
    await u2.click(within(await screen.findByRole('radiogroup', { name: 'Hair thickness' })).getByRole('radio', { name: 'Fine' }))
    await u2.click(await bookButton())
    await waitFor(() => expect(posts).toHaveLength(2))
    expect(posts[1].body.hair).toEqual({ thickness: 'fine' })
    expect(posts[1].key).not.toBe(posts[0].key)
  })
})

describe('FE-HAIR-03: answers belong to their service', () => {
  it('answer, change to a cut, then Book: no hair is sent', async () => {
    const { user, router } = renderApp(check('svc-cut-medium-long'))
    await user.click(within(await screen.findByRole('radiogroup', { name: 'Hair length' })).getByRole('radio', { name: /^Long/ }))
    await router.navigate(check('svc-cut-short'))
    await user.click(await bookButton())
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0].body).toEqual({ serviceId: 'svc-cut-short', startAt: T1100 })
  })
})

describe('FE-HAIR-04: the note and the Service row', () => {
  it('every service has the note, with one hint; its text is sent as notes', async () => {
    const { user } = renderApp(check('svc-wig-installation'))
    const note = await screen.findByRole('textbox', { name: 'Anything Teion should know? (optional)' })
    expect(screen.getByText('For example glueless or glued · up to 500 characters')).toBeVisible()
    await user.type(note, 'Glueless please')
    await user.click(await bookButton())
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0].body).toEqual({ serviceId: 'svc-wig-installation', startAt: T1100, notes: 'Glueless please' })
  })

  it('other groups have the short hint', async () => {
    renderApp(check('svc-cut-short'))
    expect(await screen.findByText('Up to 500 characters')).toBeVisible()
  })

  it("Check's band has only the title; the Service row has the time, the extras and Change", async () => {
    renderApp(check('svc-sew-in-leave-out'))
    const row = (await screen.findByText('Service')).closest('div')
    expect(document.querySelector('.app-band').textContent).not.toContain('Sew-in')
    expect(row).toHaveTextContent('Sew-in with leave-out')
    expect(row).toHaveTextContent('2 hours · 3 bundles included · Change')
    expect(within(row).getByRole('link', { name: 'Change service' })).toHaveAttribute('href', '/book?group=extensions')
  })

  it('a range says how long is set aside', async () => {
    renderApp(check('svc-keratin-medium'))
    const row = (await screen.findByText('Service')).closest('div')
    expect(row).toHaveTextContent('3–4 hours')
    expect(row).toHaveTextContent('We set aside 4 hours for you.')
  })
})

describe("FE-CNS-10: what it's for", () => {
  const forGroup = () => screen.findByRole('group', { name: "What's it for?" })

  it('the 7 groups and "Not sure yet"; from about=colour, Colour is ticked', async () => {
    renderApp(check('svc-consultation', '&about=colour'))
    const group = await forGroup()
    const boxes = within(group).getAllByRole('checkbox')
    expect(boxes.map((b) => b.closest('label').textContent)).toEqual(['Hair extensions', 'Colour', 'Relaxer', 'Keratin', 'Cutting', 'Pixie cut and relaxer', 'Weddings', 'Not sure yet'])
    expect(boxes.filter((b) => b.checked).map((b) => b.closest('label').textContent)).toEqual(['Colour'])
    expect(within(group).getByText('Tick all that apply')).toBeVisible()
  })

  it('from multi=1 nothing is ticked; Book with nothing ticked says "Tick at least one."', async () => {
    const { user } = renderApp(check('svc-consultation', '&multi=1'))
    const group = await forGroup()
    expect(within(group).getAllByRole('checkbox').some((b) => b.checked)).toBe(false)
    await user.click(await bookButton())
    expect(within(group).getByText('Tick at least one.')).toBeVisible()
    expect(posts).toEqual([])
  })

  it('"Not sure yet" clears the others, and a group clears "Not sure yet"', async () => {
    const { user } = renderApp(check('svc-consultation', '&about=colour'))
    const group = await forGroup()
    await user.click(within(group).getByRole('checkbox', { name: 'Not sure yet' }))
    expect(within(group).getByRole('checkbox', { name: 'Colour' })).not.toBeChecked()
    await user.click(within(group).getByRole('checkbox', { name: 'Keratin' }))
    expect(within(group).getByRole('checkbox', { name: 'Not sure yet' })).not.toBeChecked()
    await user.click(await bookButton())
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0].body.consultFor).toEqual({ groups: ['keratin'] })
  })

  it('"Not sure yet" sends no groups', async () => {
    const { user } = renderApp(check('svc-consultation'))
    await user.click(within(await forGroup()).getByRole('checkbox', { name: 'Not sure yet' }))
    await user.click(await bookButton())
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0].body.consultFor).toEqual({ groups: [] })
  })

  it('unticking the group it came from drops the service', async () => {
    const { user } = renderApp(check('svc-consultation', '&about=colour&for=svc-balayage'))
    const group = await forGroup()
    await user.click(within(group).getByRole('checkbox', { name: 'Colour' }))
    await user.click(within(group).getByRole('checkbox', { name: 'Colour' }))
    await user.click(await bookButton())
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0].body.consultFor).toEqual({ groups: ['colour'] })
  })

  it('survives sign-in with Colour ticked', async () => {
    setTestSession(null)
    const { user } = renderApp(check('svc-consultation', '&about=colour&for=svc-balayage'))
    await user.click(await screen.findByRole('button', { name: 'Continue as test user' }))
    const group = await forGroup()
    expect(within(group).getByRole('checkbox', { name: 'Colour' })).toBeChecked()
  })
})

describe('FE-CNS-11 and FE-CNS-12: one visit', () => {
  it('a second tick asks "In one visit?"; back to one hides it and drops the answer', async () => {
    const { user } = renderApp(check('svc-consultation', '&about=extensions'))
    const group = await forGroup()
    expect(screen.queryByRole('radiogroup', { name: 'In one visit?' })).toBeNull()
    await user.click(within(group).getByRole('checkbox', { name: 'Colour' }))
    const visit = screen.getByRole('radiogroup', { name: 'In one visit?' })
    await user.click(await bookButton())
    expect(within(visit).getByText('Choose one.')).toBeVisible()
    expect(posts).toEqual([])
    await user.click(within(visit).getByRole('radio', { name: 'Yes, one visit' }))
    await user.click(within(group).getByRole('checkbox', { name: 'Colour' }))
    expect(screen.queryByRole('radiogroup', { name: 'In one visit?' })).toBeNull()
    await user.click(await bookButton())
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0].body.consultFor).toEqual({ groups: ['extensions'] })
  })

  it('★FE-CNS-12: the body has the groups in order, the visit and the service', async () => {
    const { user } = renderApp(check('svc-consultation', '&about=colour&for=svc-balayage'))
    const group = await forGroup()
    await user.click(within(group).getByRole('checkbox', { name: 'Hair extensions' }))
    await user.click(screen.getByRole('radio', { name: 'Yes, one visit' }))
    await user.click(await bookButton())
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0].body.consultFor).toEqual({ groups: ['extensions', 'colour'], oneVisit: 'yes', serviceId: 'svc-balayage' })
  })

  // Pricing part 2, Task 7 (a part 1 leftover): a typed `for` outside `about`'s group is dropped, so the
  // server never gets a service it refuses (consultFor.serviceId)
  it('FE-BKG-17b: a for= outside the about= group, or unknown, is dropped', async () => {
    const { user } = renderApp(check('svc-consultation', '&about=colour&for=svc-sew-in-leave-out'))
    await forGroup()
    await user.click(await bookButton())
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0].body.consultFor).toEqual({ groups: ['colour'] })
  })
})

const forGroup = () => screen.findByRole('group', { name: "What's it for?" })

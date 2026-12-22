// Pricing part 1, Task 9: the group list of round 3 (FE-BKG-13..17, P1-Q).
import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pinDate } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { meAs } from '../support/fixtures/me.js'
import { servicesFixture, teionServicesFixture } from '../support/fixtures/services.js'
import { renderApp } from '../support/renderApp.jsx'
import { API, server } from '../support/server.js'
import { setPhone } from '../support/viewport.js'

const main = () => within(screen.getByRole('main'))
const useList = (body) => server.use(http.get(`${API}/services`, () => HttpResponse.json(body)))
const GROUP_NAMES = ['Hair extensions', 'Colour', 'Relaxer', 'Keratin', 'Cutting', 'Pixie cut and relaxer', 'Weddings']

beforeEach(() => {
  pinDate()
  setPhone()
  setTestSession({ user: { id: 'user_ret' } })
  server.use(http.get(`${API}/me`, () => HttpResponse.json(meAs('returning'))))
  useList(teionServicesFixture())
})
afterEach(() => vi.useRealTimers())

// A group row: a disclosure button, or (consultation only) a link
const groupRow = (name) => main().queryByRole('button', { name: new RegExp(`^${name},`) }) ?? main().getByRole('link', { name: new RegExp(`^${name},`) })

describe('FE-BKG-13: seven one-line groups', () => {
  it('in seed order, each with its "from" price or "consultation first"', async () => {
    renderApp('/book')
    await screen.findByRole('button', { name: /^Hair extensions,/ })
    const rows = GROUP_NAMES.map(groupRow)
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining('from TTD 600'),
      expect.stringContaining('consultation first'),
      expect.stringContaining('from TTD 420'),
      expect.stringContaining('from TTD 900'),
      expect.stringContaining('from TTD 250'),
      expect.stringContaining('from TTD 480'),
      expect.stringContaining('consultation first'),
    ])
    // Colour and Weddings are links; the rest open in place
    expect(rows.map((r) => r.tagName)).toEqual(['BUTTON', 'A', 'BUTTON', 'BUTTON', 'BUTTON', 'BUTTON', 'A'])
    for (const r of rows.filter((x) => x.tagName === 'BUTTON')) expect(r).toHaveAttribute('aria-expanded', 'false')
  })

  it('the groups, then the two help rows, then the foot line, and no descriptions', async () => {
    renderApp('/book')
    await screen.findByRole('button', { name: /^Hair extensions,/ })
    const order = [...GROUP_NAMES.map(groupRow), main().getByRole('link', { name: /^More than one service/ }), main().getByRole('link', { name: /^Not sure what you need/ })]
    for (let i = 1; i < order.length; i += 1) expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(main().queryByText(/3 bundles included/)).toBeNull()
  })

  it('opening Relaxer closes any other group and shows short rows', async () => {
    const { user } = renderApp('/book')
    await user.click(await screen.findByRole('button', { name: /^Hair extensions,/ }))
    expect(main().getByRole('button', { name: /^Hair extensions,/ })).toHaveAttribute('aria-expanded', 'true')
    await user.click(main().getByRole('button', { name: /^Relaxer,/ }))
    expect(main().getByRole('button', { name: /^Relaxer,/ })).toHaveAttribute('aria-expanded', 'true')
    expect(main().getByRole('button', { name: /^Hair extensions,/ })).toHaveAttribute('aria-expanded', 'false')
    const row = main().getByRole('link', { name: 'Relaxer root touch-up, 2 hours, From TTD 420' })
    expect(row).toHaveAttribute('href', '/book?service=svc-relaxer-root-touch-up')
    expect(row.textContent).not.toContain('A relaxer on your new growth')
    expect(main().queryByRole('link', { name: /^Sew-in with leave-out/ })).toBeNull()
  })
})

describe('FE-BKG-14: consultation rows', () => {
  it('a service that needs a consultation says so and links to its screen', async () => {
    const { user } = renderApp('/book')
    await user.click(await screen.findByRole('button', { name: /^Relaxer,/ }))
    const row = main().getByRole('link', { name: 'Virgin relaxer, Starts with a consultation' })
    expect(row).toHaveAttribute('href', '/book?service=svc-virgin-relaxer')
  })

  it('every open group ends with "Not sure which one?"', async () => {
    const { user } = renderApp('/book')
    await screen.findByRole('button', { name: /^Relaxer,/ })
    for (const [name, key] of [['Relaxer', 'relaxer'], ['Keratin', 'keratin'], ['Hair extensions', 'extensions']]) {
      await user.click(main().getByRole('button', { name: new RegExp(`^${name},`) }))
      const box = main().getByRole('link', { name: 'Not sure which one? Book a consultation, TTD 150' })
      expect(box).toHaveAttribute('href', `/book?service=svc-consultation&about=${key}`)
    }
  })

  it('the help rows', async () => {
    renderApp('/book')
    expect(await screen.findByRole('link', { name: /^More than one service\W+One consultation; Teion plans and books the visit$/ })).toHaveAttribute('href', '/book?service=svc-consultation&multi=1')
    expect(main().getByRole('link', { name: /^Not sure what you need\W+A 20-minute consultation, TTD 150/ })).toHaveAttribute('href', '/book?service=svc-consultation')
    expect(main().getByRole('link', { name: /^Colour,/ })).toHaveAttribute('href', '/book?group=colour')
    expect(main().getByRole('link', { name: /^Weddings,/ })).toHaveAttribute('href', '/book?group=weddings')
  })
})

describe('FE-BKG-15: choosing a service', () => {
  it('moves to the day step, whose band line names it, its time range and price, with the description under it', async () => {
    const { user, router } = renderApp('/book')
    await user.click(await screen.findByRole('button', { name: /^Keratin,/ }))
    const row = main().getByRole('link', { name: 'Keratin, medium length, 3–4 hours, From TTD 1,500' })
    await user.click(row)
    expect(await screen.findByRole('heading', { level: 1, name: 'Choose a day' })).toBeVisible()
    expect(router.state.location.search).toBe('?service=svc-keratin-medium')
    const band = screen.getByText(/^Keratin, medium length · 3–4 hours · From TTD 1,500 ·/)
    expect(within(band).getByRole('link', { name: 'Change service' })).toHaveAttribute('href', '/book?group=keratin')
    expect(screen.getByText('The price varies with thickness.')).toBeVisible()
  })
})

describe('FE-BKG-16: an old list', () => {
  it('shows one group, "Other services", open, with the rows at their fixed prices', async () => {
    useList(servicesFixture())
    renderApp('/book')
    const group = await screen.findByRole('button', { name: /^Other services,/ })
    expect(group).toHaveAttribute('aria-expanded', 'true')
    expect(main().getByRole('link', { name: 'Hair Styling, 1 hour, TTD 250' })).toBeVisible()
    expect(main().queryByRole('button', { name: /^Hair extensions/ })).toBeNull()
  })
})

describe('FE-BKG-17: a group in the URL', () => {
  it('opens that group and focuses it', async () => {
    renderApp('/book?group=extensions')
    const group = await screen.findByRole('button', { name: /^Hair extensions,/ })
    expect(group).toHaveAttribute('aria-expanded', 'true')
    await waitFor(() => expect(group).toHaveFocus())
    expect(main().getByRole('link', { name: /^Sew-in with leave-out, 2 hours, From TTD 700/ })).toBeVisible()
  })

  it('survives sign-in', async () => {
    setTestSession(null)
    const { router, user } = renderApp('/book?group=extensions')
    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'))
    await user.click(await screen.findByRole('button', { name: 'Continue as test user' }))
    expect(await screen.findByRole('button', { name: /^Hair extensions,/ })).toHaveAttribute('aria-expanded', 'true')
    expect(router.state.location.search).toBe('?group=extensions')
  })

  it('the foot line is in full ink', async () => {
    renderApp('/book')
    const foot = await screen.findByText('Prices can go up on the day, depending on your hair. You pay at the salon.')
    expect(foot).not.toHaveClass('app-meta')
  })
})

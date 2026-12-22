// The page a regular opens from Teion's link (01 §3.58): /join/:code.
import { act, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'
import { endSession } from '../../src/auth/endSession.js'
import { meAs, meFixture } from '../support/fixtures/me.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { renderApp } from '../support/renderApp.jsx'
import { API, apiCalls, server } from '../support/server.js'

const CODE = '0123456789abcdef0123456789abcdef'
const PATH = `/join/${CODE}`
const INVITE = 'Teion invited you to book online'
const DEAD = "This link isn't working any more"
const OFF_MESSAGE = "This link isn't working any more. You can still send your details, and Teion will approve you."

// What the server would say; the tests change it as they go
let state
beforeEach(() => {
  setTestSession()
  state = { works: true, me: meAs('none') }
  server.use(
    http.get(`${API}/me`, () => HttpResponse.json(state.me)),
    http.post(`${API}/regulars-link/check`, async ({ request }) => HttpResponse.json({ works: state.works && (await request.json()).code === CODE })),
    http.post(`${API}/me/client-application`, async ({ request }) => {
      const { joinCode } = await request.json()
      if (joinCode && !state.works) return HttpResponse.json({ error: { code: 'JOIN_LINK_OFF', message: OFF_MESSAGE } }, { status: 422 })
      state.me = meAs(joinCode ? 'returning' : 'pending')
      return HttpResponse.json({ client: state.me.client }, { status: 201 })
    }),
    http.post(`${API}/me/join`, () => {
      state.me = meAs('returning')
      return HttpResponse.json({ client: state.me.client })
    }),
  )
})

const signedIn = (me) => {
  state.me = typeof me === 'string' ? meAs(me) : me
  setTestSession({ user: { id: 'user_new' } })
}
const title = (name) => screen.findByRole('heading', { level: 1, name })
const posts = (path) => apiCalls.filter((c) => c.method === 'POST' && c.path === `/api/v1${path}`)
const at = (router) => router.state.location.pathname + router.state.location.search
const field = (name) => screen.getByLabelText(name)
async function fill(user) {
  await user.type(field('First name'), 'Shani')
  await user.type(field('Last name'), 'Persad')
  await user.type(field('Phone number'), '868-752-0000')
  await user.click(screen.getByRole('checkbox'))
}
const send = (user) => user.click(screen.getByRole('button', { name: 'Send my details' }))

describe('FE-JOIN-01: signed out, with a working link', () => {
  it('shows the invitation, and stays out of search engines', async () => {
    renderApp(PATH)
    expect(await title(INVITE)).toBeVisible()
    expect(screen.getByText('Make your account and tell us your name and number. It only takes a minute, then you can book.')).toBeVisible()
    expect(document.head.querySelectorAll('meta[name="robots"][content="noindex"]')).toHaveLength(1)
  })

  it.each([
    ['Create your account', '/sign-up'],
    ['I already have an account', '/sign-in'],
  ])('%s goes to %s and comes back to the link', async (name, path) => {
    const { router, user } = renderApp(PATH)
    await title(INVITE)
    await user.click(screen.getByRole('link', { name }))
    expect(at(router)).toBe(`${path}?redirect_url=${encodeURIComponent(PATH)}`)
    if (path === '/sign-up') {
      expect(screen.getByText('After you sign up, tell us your name and number, then you can book.')).toBeVisible()
      expect(screen.queryByText(/approve/)).toBeNull()
    }
    await user.click(screen.getByRole('button', { name: 'Continue as test user' }))
    expect(await title('Tell us about you')).toBeVisible()
    expect(at(router)).toBe(PATH)
  })
})

describe('FE-JOIN-02: signed in, no record yet', () => {
  it('sends the form with the code and goes straight to booking', async () => {
    signedIn('none')
    const { router, user } = renderApp(PATH)
    await title('Tell us about you')
    expect(screen.getByText('Teion invited you, so you can book as soon as you send this.')).toBeVisible()
    expect(within(screen.getByRole('main')).queryByText(/approved by Teion before/)).toBeNull()
    await fill(user)
    await send(user)
    await waitFor(() => expect(router.state.location.pathname).toBe('/book'))
    const [sent] = posts('/me/client-application')
    expect(sent.body).toEqual({ firstName: 'Shani', lastName: 'Persad', phone: '868-752-0000', consent: true, joinCode: CODE })
    expect(sent.key).toMatch(/^[0-9a-f-]{36}$/)
  })
})

describe('FE-JOIN-03: a link that does not work', () => {
  it.each([
    ['turned off', PATH],
    ['cut short', PATH.slice(0, -3)],
    ['with something extra', `${PATH}.`],
  ])('signed out, %s: says so and offers the ordinary sign-up', async (what, path) => {
    state.works = what !== 'turned off'
    renderApp(path)
    expect(await title(DEAD)).toBeVisible()
    expect(screen.getByText('You can still sign up, and Teion will approve you.')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Sign up' })).toHaveAttribute('href', '/sign-up?redirect_url=%2Fapply')
  })

  it('signed in: offers the ordinary form', async () => {
    state.works = false
    signedIn('none')
    renderApp(PATH)
    await title(DEAD)
    expect(screen.getByRole('link', { name: 'Send my details to Teion' })).toHaveAttribute('href', '/apply')
  })

  it('a failed check offers Try again, not the dead-link screen', async () => {
    let down = true
    server.use(http.post(`${API}/regulars-link/check`, () => (down ? HttpResponse.error() : HttpResponse.json({ works: true }))))
    const { user } = renderApp(PATH)
    const again = await screen.findByRole('button', { name: 'Try again' }, { timeout: 8000 })
    expect(screen.queryByText(DEAD)).toBeNull()
    down = false
    await user.click(again)
    expect(await title(INVITE)).toBeVisible()
  }, 12_000)
})

it('FE-JOIN-04: the link stops while they fill in the form: what they typed stays, and the next press applies as usual', async () => {
  signedIn('none')
  const { user } = renderApp(PATH)
  await title('Tell us about you')
  await fill(user)
  state.works = false
  await send(user)
  expect(await screen.findByRole('alert')).toHaveTextContent(OFF_MESSAGE)
  expect(field('First name')).toHaveValue('Shani')
  expect(field('Last name')).toHaveValue('Persad')
  expect(field('Phone number')).toHaveValue('868-752-0000')
  expect(screen.getByRole('checkbox')).toBeChecked()
  expect(screen.queryByText(/you can book as soon as you send this/)).toBeNull()

  await send(user)
  expect(await title('Thanks, Shani')).toBeVisible()
  const [first, second] = posts('/me/client-application')
  expect(first.body.joinCode).toBe(CODE)
  expect(second.body).not.toHaveProperty('joinCode')
  expect(second.key).not.toBe(first.key)
})

describe('FE-JOIN-05: the link survives switching between sign-up and sign-in', () => {
  it.each(['/sign-up', '/sign-in'])('%s without a redirect_url still comes back to the link', async (path) => {
    const { router, user } = renderApp(PATH)
    await title(INVITE)
    await user.click(screen.getByRole('link', { name: 'I already have an account' }))
    await act(() => router.navigate(path))
    await user.click(await screen.findByRole('button', { name: 'Continue as test user' }))
    expect(await title('Tell us about you')).toBeVisible()
    expect(at(router)).toBe(PATH)
  })

  it.each(['/sign-up', '/sign-in'])("Clerk's own link to %s, which passes the full address, comes back to the link", async (path) => {
    const { router, user } = renderApp(PATH)
    await title(INVITE)
    await act(() => router.navigate(`${path}?redirect_url=${encodeURIComponent(window.location.origin + PATH)}`))
    if (path === '/sign-up') expect(screen.getByText('After you sign up, tell us your name and number, then you can book.')).toBeVisible()
    await user.click(await screen.findByRole('button', { name: 'Continue as test user' }))
    expect(await title('Tell us about you')).toBeVisible()
    expect(at(router)).toBe(PATH)
  })

  it('an explicit redirect_url still wins', async () => {
    const { router, user } = renderApp(PATH)
    await title(INVITE)
    await user.click(screen.getByRole('link', { name: 'Create your account' }))
    await act(() => router.navigate('/sign-in?redirect_url=%2Fprivacy'))
    await user.click(await screen.findByRole('button', { name: 'Continue as test user' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/privacy'))
  })

  it('after joining it is forgotten', async () => {
    const { router, user } = renderApp(PATH)
    await title(INVITE)
    await user.click(screen.getByRole('link', { name: 'Create your account' }))
    await user.click(screen.getByRole('button', { name: 'Continue as test user' }))
    await title('Tell us about you')
    await fill(user)
    await send(user)
    await waitFor(() => expect(router.state.location.pathname).toBe('/book'))
    expect(sessionStorage.getItem('teion:join-code')).toBeNull()
  })

  it('after signing out it is forgotten', async () => {
    sessionStorage.setItem('teion:join-code', CODE)
    await endSession({ signOut: async () => {}, queryClient: { clear: () => {} } })
    expect(sessionStorage.getItem('teion:join-code')).toBeNull()
  })
})

// Final review: the header's own buttons sit above the invitation, so they must not lose the link
describe('FE-JOIN-10: leaving by the header keeps the link', () => {
  it.each(['Book now', 'Sign in'])('signed out, %s: after signing in they are back on the link', async (name) => {
    const { router, user } = renderApp(PATH)
    await title(INVITE)
    await user.click(within(screen.getByRole('banner')).getAllByRole('link', { name })[0])
    await user.click(await screen.findByRole('button', { name: 'Continue as test user' }))
    await waitFor(() => expect(at(router)).toBe(PATH))
    expect(await title('Tell us about you')).toBeVisible()
  })

  it('on the form, Book now comes back to it, and they still join with the link', async () => {
    signedIn('none')
    const { router, user } = renderApp(PATH)
    await title('Tell us about you')
    await user.click(within(screen.getByRole('banner')).getAllByRole('link', { name: 'Book now' })[0])
    expect(await screen.findByText('Teion invited you, so you can book as soon as you send this.')).toBeVisible()
    expect(at(router)).toBe(PATH)
  })

  it('a link that stopped is forgotten, so /apply is the ordinary form', async () => {
    sessionStorage.setItem('teion:join-code', CODE)
    state.works = false
    signedIn('none')
    const { router, user } = renderApp('/apply')
    await user.click(await screen.findByRole('link', { name: 'Send my details to Teion' }))
    expect(await screen.findByText(/New clients are approved by Teion/)).toBeVisible()
    expect(at(router)).toBe('/apply')
  })
})

it.each(['pending', 'windowClosed', 'windowOpen'])('FE-JOIN-06: %s: nothing is sent until they press Use this link', async (name) => {
  signedIn(name)
  const { router, user } = renderApp(PATH)
  await title(INVITE)
  expect(screen.getByText("Use Teion's link and you can book online right away.")).toBeVisible()
  expect(posts('/me/join')).toHaveLength(0)
  await user.click(screen.getByRole('button', { name: 'Use this link' }))
  await waitFor(() => expect(router.state.location.pathname).toBe('/book'))
  expect(posts('/me/join').map((c) => c.body)).toEqual([{ code: CODE }])
})

it('FE-JOIN-06: if the link stops first, they see where their application stands', async () => {
  signedIn('pending')
  server.use(http.post(`${API}/me/join`, () => HttpResponse.json({ error: { code: 'JOIN_LINK_OFF', message: OFF_MESSAGE } }, { status: 422 })))
  const { user } = renderApp(PATH)
  await user.click(await screen.findByRole('button', { name: 'Use this link' }))
  expect(await title('Thanks, Shani')).toBeVisible()
})

describe('FE-JOIN-07: the link has nothing to add', () => {
  it.each([true, false])('someone already Returning goes to booking (link works: %s)', async (works) => {
    state.works = works
    signedIn('returning')
    const { router } = renderApp(PATH)
    await waitFor(() => expect(router.state.location.pathname).toBe('/book'))
    expect(posts('/me/join')).toHaveLength(0)
  })

  it.each([
    ['rejected', /Online booking isn't available for your account/],
    ['suspended', /Online booking is paused for your account/],
  ])('%s: their usual status, with no way to use the link', async (name, text) => {
    signedIn(name)
    renderApp(PATH)
    expect(await screen.findByText(text)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Use this link' })).toBeNull()
  })
})

it.each([
  ['with no client record', { ...meFixture({ isOwner: true }), client: null }],
  ['with one', meFixture({ isOwner: true })],
])('FE-JOIN-08: Teion opening his own link (%s) sees what it is, and no form', async (_, me) => {
  signedIn(me)
  renderApp(PATH)
  expect(await title('This is your link for regulars')).toBeVisible()
  expect(screen.getByText('They open it, make an account and can book straight away.')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Back to Clients' })).toHaveAttribute('href', '/admin/clients')
  expect(screen.queryByLabelText('First name')).toBeNull()
})

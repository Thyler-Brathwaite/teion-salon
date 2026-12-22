import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'
import { retryMessage } from '../../src/features/account/applicationForm.js'
import { meAs } from '../support/fixtures/me.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { renderApp } from '../support/renderApp.jsx'
import { API, requests, server } from '../support/server.js'

const APPLY = `${API}/me/client-application`

// /me answers `none` until `state.me` changes; POSTs are recorded with their key and body.
let state
let posts
beforeEach(() => {
  setTestSession({ user: { id: 'user_new' } })
  state = { me: 'none' }
  posts = []
  server.use(http.get(`${API}/me`, () => HttpResponse.json(meAs(state.me))))
})

const onPost = (respond) =>
  server.use(
    http.post(APPLY, async ({ request }) => {
      posts.push({ key: request.headers.get('Idempotency-Key'), body: await request.json() })
      return respond(posts.length)
    }),
  )

const pendingReply = () => {
  state.me = 'pending'
  return HttpResponse.json({ client: meAs('pending').client }, { status: 201 })
}

const field = (name) => screen.getByLabelText(name)
const sendButton = () => screen.getByRole('button', { name: /Send my details|Sending…/ })

async function fillValid(user, { phone = '868-752-0000' } = {}) {
  await user.type(field('First name'), 'Shani')
  await user.type(field('Last name'), 'Persad')
  await user.type(field('Phone number'), phone)
  await user.click(screen.getByRole('checkbox'))
}

async function openForm() {
  const app = renderApp('/apply')
  expect(await screen.findByRole('heading', { level: 1, name: 'Tell us about you' })).toBeVisible()
  return app
}

describe('the new-client application (/apply)', () => {
  it('FE-FORM-01: an empty form shows four field errors, focuses the summary and sends nothing', async () => {
    onPost(() => pendingReply())
    const { user } = await openForm()
    await user.click(sendButton())
    const summary = screen.getByRole('alert')
    expect(summary).toHaveFocus()
    expect(within(summary).getByText('Please check the highlighted fields.')).toBeVisible()
    for (const message of [
      'Enter your first name',
      'Enter your last name',
      'Enter your phone number',
      'Tick the box to agree, so Teion can contact you about appointments',
    ]) {
      expect(within(summary).getByRole('link', { name: message })).toBeVisible()
    }
    expect(field('First name')).toHaveAttribute('aria-invalid', 'true')
    expect(field('First name')).toHaveAccessibleDescription('Enter your first name')
    expect(posts).toHaveLength(0)
  })

  it('FE-FORM-01: while sending, the button reads "Sending…" and is disabled', async () => {
    let release
    onPost(() => new Promise((r) => (release = () => r(pendingReply()))))
    const { user } = await openForm()
    await fillValid(user)
    await user.click(sendButton())
    await waitFor(() => expect(sendButton()).toHaveTextContent('Sending…'))
    expect(sendButton()).toBeDisabled()
    release()
    expect(await screen.findByRole('heading', { level: 1, name: 'Thanks, Shani' })).toBeVisible()
  })

  it('FE-FORM-02: the server refusing the phone marks the field, with our words, and focuses the summary', async () => {
    onPost(() =>
      HttpResponse.json(
        {
          error: {
            code: 'VALIDATION_FAILED',
            message: 'Request validation failed',
            details: { fields: [{ location: 'body', path: 'phone', message: 'must be a valid phone number' }] },
          },
        },
        { status: 400 },
      ))
    const { user } = await openForm()
    await fillValid(user)
    await user.click(sendButton())
    const summary = await screen.findByRole('alert')
    await waitFor(() => expect(summary).toHaveFocus())
    const phone = field('Phone number')
    expect(phone).toHaveAttribute('aria-invalid', 'true')
    expect(phone).toHaveAccessibleDescription(expect.stringContaining('Enter a phone number like 868-752-3174'))
    expect(within(summary).getByRole('link', { name: 'Enter a phone number like 868-752-3174' })).toHaveAttribute(
      'href',
      '#apply-phone',
    )
  })

  it('FE-FORM-03: a 201 shows the pending screen, after asking /me again', async () => {
    onPost(() => pendingReply())
    const { user } = await openForm()
    await fillValid(user)
    await user.click(sendButton())
    expect(await screen.findByRole('heading', { level: 1, name: 'Thanks, Shani' })).toBeVisible()
    const postAt = requests.findIndex((r) => r.method === 'POST')
    expect(requests.slice(postAt + 1)).toContainEqual({ method: 'GET', path: '/api/v1/me' })
    expect(posts[0].body).toEqual({ firstName: 'Shani', lastName: 'Persad', phone: '868-752-0000', consent: true })
  })

  it('FE-FORM-04: 409 APPLICATION_EXISTS shows the status, with no error text', async () => {
    onPost(() => {
      state.me = 'pending'
      return HttpResponse.json({ error: { code: 'APPLICATION_EXISTS', message: 'An application already exists' } }, { status: 409 })
    })
    const { user } = await openForm()
    await fillValid(user)
    await user.click(sendButton())
    expect(await screen.findByRole('heading', { level: 1, name: 'Thanks, Shani' })).toBeVisible()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByText(/already/i)).toBeNull()
  })

  it('FE-FORM-05: a short 429 asks to wait seconds; the form keeps its values', async () => {
    onPost(() =>
      HttpResponse.json({ error: { code: 'RATE_LIMITED' } }, { status: 429, headers: { 'Retry-After': '30' } }))
    const { user } = await openForm()
    await fillValid(user)
    await user.click(sendButton())
    expect(await screen.findByText('Too many tries. Please wait 30 seconds.')).toBeVisible()
    expect(field('First name')).toHaveValue('Shani')
    expect(field('Phone number')).toHaveValue('868-752-0000')
  })

  it('FE-FORM-05: a day-long 429 speaks in hours, not 86000 seconds (Review Focus 3)', async () => {
    onPost(() =>
      HttpResponse.json({ error: { code: 'RATE_LIMITED' } }, { status: 429, headers: { 'Retry-After': '86000' } }))
    const { user } = await openForm()
    await fillValid(user)
    await user.click(sendButton())
    expect(await screen.findByText(/try again in about 24 hours/)).toBeVisible()
    expect(screen.queryByText(/86000/)).toBeNull()
    expect(field('Last name')).toHaveValue('Persad')
  })

  it('retryMessage: seconds up to 90, then hours (1 hour singular)', () => {
    expect(retryMessage(90)).toBe('Too many tries. Please wait 90 seconds.')
    expect(retryMessage(91)).toBe(
      "You've sent this form too many times today. Please try again in about 1 hour, or call (868) 752-3174.",
    )
    expect(retryMessage(3601)).toMatch(/about 2 hours,/)
  })

  it('FE-FORM-06: the notes stay on one line; the counter counts down; the body holds singleLine of it', async () => {
    onPost(() => pendingReply())
    const { user } = await openForm()
    const notes = field('Anything Teion should know? (optional)')
    await user.type(notes, 'abc')
    expect(screen.getByText('497 characters left')).toBeVisible()
    await user.clear(notes)
    await user.type(notes, 'line one')
    await user.keyboard('{Enter}')
    await user.type(notes, ' line two')
    expect(notes).toHaveValue('line one line two')
    await user.clear(notes)
    await user.click(notes)
    await user.paste('a\nb')
    expect(notes).toHaveValue('a b')
    await user.type(notes, '  ')
    await fillValid(user)
    await user.click(sendButton())
    await screen.findByRole('heading', { level: 1, name: 'Thanks, Shani' })
    expect(posts[0].body.notes).toBe('a b')
  })

  it('FE-FORM-06: empty notes are left out of the body', async () => {
    onPost(() => pendingReply())
    const { user } = await openForm()
    await user.type(field('Anything Teion should know? (optional)'), '   ')
    await fillValid(user)
    await user.click(sendButton())
    await screen.findByRole('heading', { level: 1, name: 'Thanks, Shani' })
    expect(posts[0].body).not.toHaveProperty('notes')
  })

  it('FE-FORM-07 (apply half): +1 868 752 0000 passes and is sent as typed', async () => {
    onPost(() => pendingReply())
    const { user } = await openForm()
    await fillValid(user, { phone: '+1 868 752 0000' })
    await user.click(sendButton())
    await screen.findByRole('heading', { level: 1, name: 'Thanks, Shani' })
    expect(posts[0].body.phone).toBe('+1 868 752 0000')
  })

  it('FE-FORM-08: a network failure keeps the form; Send again reuses the same key; success drops it', async () => {
    onPost((n) => (n === 1 ? HttpResponse.error() : pendingReply()))
    const { user } = await openForm()
    await fillValid(user)
    await user.click(sendButton())
    expect(await screen.findByText(/Can't reach the booking system right now/)).toBeVisible()
    expect(field('First name')).toHaveValue('Shani')
    await user.click(sendButton())
    expect(await screen.findByRole('heading', { level: 1, name: 'Thanks, Shani' })).toBeVisible()
    expect(posts).toHaveLength(2)
    expect(posts[1].key).toBe(posts[0].key)
    expect(sessionStorage.getItem('teion:idem:apply')).not.toBe(posts[0].key)
  })

  it('FE-FORM-09: the privacy link opens in a new tab and says so (Review Focus 4)', async () => {
    await openForm()
    const link = screen.getByRole('link', { name: /privacy notice/ })
    expect(link).toHaveAttribute('href', '/privacy')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link.getAttribute('rel')).toContain('noopener')
    expect(link).toHaveAccessibleName(expect.stringContaining('opens in a new tab'))
  })

  it('the inputs are tied to their hints, and the phone input is a tel input', async () => {
    await openForm()
    const phone = field('Phone number')
    expect(phone).toHaveAttribute('id', 'apply-phone')
    expect(phone).toHaveAttribute('type', 'tel')
    expect(phone).toHaveAttribute('inputmode', 'tel')
    expect(phone).toHaveAttribute('autocomplete', 'tel')
    expect(phone).toHaveAccessibleDescription(
      'So Teion can reach you about your appointments. For example 868-752-3174.',
    )
    expect(field('Anything Teion should know? (optional)')).toHaveAttribute('maxlength', '500')
  })

  it('F3-K: someone who has applied sees their status at /apply', async () => {
    state.me = 'pending'
    renderApp('/apply')
    expect(await screen.findByRole('heading', { level: 1, name: 'Thanks, Shani' })).toBeVisible()
  })

  it('F3-K: someone who can book is sent from /apply to /book', async () => {
    state.me = 'returning'
    const { router } = renderApp('/apply')
    await waitFor(() => expect(router.state.location.pathname).toBe('/book'))
  })

  it('prefills the names from the signed-in account', async () => {
    setTestSession({ user: { id: 'user_new', firstName: 'Shani', lastName: 'Persad' } })
    await openForm()
    expect(field('First name')).toHaveValue('Shani')
    expect(field('Last name')).toHaveValue('Persad')
  })

  it('FE-ELIG-11 on /apply: /me failing shows the error and Try again, never the form (Review Focus 2)', async () => {
    server.use(http.get(`${API}/me`, () => HttpResponse.error()))
    const { router } = renderApp('/apply')
    expect(await screen.findByText(/Can't reach the booking system right now/, {}, { timeout: 6000 })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible()
    expect(screen.queryByLabelText('First name')).toBeNull()
    expect(router.state.location.pathname).toBe('/apply')
  }, 10_000)
})

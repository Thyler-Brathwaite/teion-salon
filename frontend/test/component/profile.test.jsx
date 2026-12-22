import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'
import { plain, statusFor } from '../../src/features/eligibility/statusCopy.js'
import { meAs } from '../support/fixtures/me.js'
import { setTestSession, testSession } from '../support/fakeSession.jsx'
import { renderApp } from '../support/renderApp.jsx'
import { API, server } from '../support/server.js'

let me
let patches
beforeEach(() => {
  setTestSession({ user: { id: 'user_new' } })
  me = meAs('returning')
  patches = []
  server.use(http.get(`${API}/me`, () => HttpResponse.json(me)))
})

const main = () => screen.getByRole('main')
const accountNav = () => screen.getByRole('navigation', { name: 'Account' })
const bannerWith = (text) => screen.queryAllByRole('status').find((el) => el.textContent.includes(text))

describe('the account banner (FE-ELIG-10)', () => {
  it.each(['none', 'pending', 'rejected', 'suspended', 'windowClosed', 'windowUnset', 'limitUpcoming', 'periodFull'])(
    '%s: /account/appointments shows its status',
    async (state) => {
      me = meAs(state)
      renderApp('/account/appointments')
      expect(await screen.findByRole('heading', { level: 1, name: 'My appointments' })).toBeVisible()
      const text = plain(statusFor(me).text)
      await waitFor(() => expect(bannerWith(text)).toBeDefined())
    },
  )

  it('the limit banner carries "3 of 3 used" (F3-H)', async () => {
    me = meAs('limitUpcoming')
    renderApp('/account/appointments')
    await waitFor(() => expect(bannerWith('3 of 3 used')).toBeDefined())
  })

  it.each(['returning', 'windowOpen'])('%s: no banner', async (state) => {
    me = meAs(state)
    const { queryClient } = renderApp('/account/appointments')
    expect(await screen.findByRole('heading', { level: 1, name: 'My appointments' })).toBeVisible()
    // Give /me its answer before checking nothing is shown
    await waitFor(() => expect(queryClient.getQueryData(['me'])).toBeDefined())
    expect(within(main()).queryByRole('status')).toBeNull()
  })

  it('/me failing on an account page shows the error and Try again', async () => {
    server.use(http.get(`${API}/me`, () => HttpResponse.error()))
    renderApp('/account/appointments')
    expect(await screen.findByText(/Can't reach the booking system right now/, {}, { timeout: 6000 })).toBeVisible()
    expect(within(main()).getByRole('button', { name: 'Try again' })).toBeVisible()
  }, 10_000)
})

describe('account navigation', () => {
  it('/account goes to /account/appointments, marked as the current page', async () => {
    const { router } = renderApp('/account')
    await waitFor(() => expect(router.state.location.pathname).toBe('/account/appointments'))
    expect(within(accountNav()).getByRole('link', { name: 'My appointments' })).toHaveAttribute('aria-current', 'page')
    expect(within(accountNav()).getByRole('link', { name: 'My details' })).not.toHaveAttribute('aria-current')
  })

  it('/account/standby is the standby list, in the account nav (F5)', async () => {
    renderApp('/account/standby')
    expect(await screen.findByRole('heading', { level: 1, name: 'Standby list' })).toBeVisible()
    expect(within(accountNav()).getByRole('link', { name: 'Standby list' })).toHaveAttribute('aria-current', 'page')
  })

  it('an unknown account page is not found', async () => {
    renderApp('/account/nope')
    expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible()
  })
})

describe('My details (/account/profile)', () => {
  const echoPatch = (reply) =>
    server.use(
      http.patch(`${API}/me/profile`, async ({ request }) => {
        const body = await request.json()
        patches.push(body)
        return reply(body)
      }),
    )

  it('FE-FORM-07 (profile half): shows the phone formatted, sends it as typed, shows the saved value and a toast', async () => {
    echoPatch(() => {
      me = { ...me, client: { ...me.client, phone: '+18687523174' } }
      return HttpResponse.json(me.client)
    })
    const { user } = renderApp('/account/profile')
    expect(await screen.findByRole('heading', { level: 1, name: 'My details' })).toBeVisible()
    const phone = await screen.findByLabelText('Phone number')
    expect(phone).toHaveValue('868-752-0000')
    expect(screen.getByLabelText('First name')).toHaveValue('Shani')
    await user.clear(phone)
    await user.type(phone, '7523174')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Your details are saved.')).toBeVisible()
    expect(patches).toEqual([{ firstName: 'Shani', lastName: 'Persad', phone: '7523174' }])
    expect(phone).toHaveValue('868-752-3174')
    expect(within(accountNav()).getByRole('link', { name: 'My details' })).toHaveAttribute('aria-current', 'page')
  })

  it('a server refusal of the phone marks the field and focuses the summary', async () => {
    echoPatch(() =>
      HttpResponse.json(
        {
          error: {
            code: 'VALIDATION_FAILED',
            details: { fields: [{ location: 'body', path: 'phone', message: 'must be a valid phone number' }] },
          },
        },
        { status: 400 },
      ))
    const { user } = renderApp('/account/profile')
    const phone = await screen.findByLabelText('Phone number')
    await user.clear(phone)
    await user.type(phone, '+44 7700 900123')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    const summary = await screen.findByRole('alert')
    await waitFor(() => expect(summary).toHaveFocus())
    expect(phone).toHaveAttribute('aria-invalid', 'true')
    expect(phone).toHaveAccessibleDescription(expect.stringContaining('Enter a phone number like 868-752-3174'))
  })

  it('an empty name is caught before sending', async () => {
    echoPatch(() => HttpResponse.json(me.client))
    const { user } = renderApp('/account/profile')
    const first = await screen.findByLabelText('First name')
    await user.clear(first)
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByRole('alert')).toHaveFocus()
    expect(first).toHaveAccessibleDescription('Enter your first name')
    expect(patches).toEqual([])
  })

  it('with no client: no form, and one "Send my details" link to /apply', async () => {
    me = meAs('none')
    renderApp('/account/profile')
    expect(await screen.findByText('Tell us about you first, then your details will show here.')).toBeVisible()
    expect(screen.queryByLabelText('Phone number')).toBeNull()
    const links = within(main()).getAllByRole('link', { name: 'Send my details' })
    expect(links).toHaveLength(1)
    expect(links[0]).toHaveAttribute('href', '/apply')
  })

  it('"Open account settings" opens the account screen (F3-L), under the delete note', async () => {
    const { user } = renderApp('/account/profile')
    expect(await screen.findByRole('heading', { level: 2, name: 'Email, password and account' })).toBeVisible()
    expect(
      screen.getByText('Deleting your account removes your details and cancels any upcoming appointments.'),
    ).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Open account settings' }))
    expect(testSession.accountSettingsOpened).toBe(1)
  })
})

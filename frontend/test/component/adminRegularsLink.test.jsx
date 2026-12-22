// Teion's link for his regulars (01 §3.58): the dialog on Admin → Clients (FE-ADM-65..69).
import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADMIN_NOW, regularsLinkFixture } from '../support/fixtures/admin.js'
import { meFixture } from '../support/fixtures/me.js'
import { pinDate } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { renderApp } from '../support/renderApp.jsx'
import { API, apiCalls, server } from '../support/server.js'
import { setWide } from '../support/viewport.js'

const PATH = `${API}/admin/regulars-link`
const NEXT = 'f'.repeat(32)
const urlOf = (code) => `${window.location.origin}/join/${code}`
const LINK = regularsLinkFixture()

// The server's link; the writes change it as the backend does
let link
beforeEach(() => {
  setTestSession({ user: { id: 'user_owner' } })
  setWide()
  link = null
  const answer = () => HttpResponse.json({ link })
  server.use(
    http.get(`${API}/me`, () => HttpResponse.json(meFixture({ isOwner: true }))),
    http.get(PATH, answer),
    http.post(PATH, () => {
      link = regularsLinkFixture(link ? { code: NEXT } : {})
      return answer()
    }),
    http.post(`${PATH}/off`, () => {
      link = { ...link, works: false }
      return answer()
    }),
    http.post(`${PATH}/on`, () => {
      link = { ...link, works: true, expiresAt: regularsLinkFixture().expiresAt }
      return answer()
    }),
  )
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const calls = (method, end = '') => apiCalls.filter((c) => c.method === method && c.path === `/api/v1/admin/regulars-link${end}`)
const dialog = () => screen.getByRole('dialog', { name: 'Link for regulars' })
const button = (name) => within(dialog()).getByRole('button', { name })
const noButton = (name) => expect(within(dialog()).queryByRole('button', { name })).toBeNull()
const whatsapp = () => within(dialog()).queryByRole('link', { name: 'Send on WhatsApp' })
const shown = () => within(dialog()).getByRole('textbox', { name: 'Link for regulars' })

async function open() {
  pinDate(ADMIN_NOW)
  const app = renderApp('/admin/clients')
  await screen.findByRole('heading', { level: 1, name: 'Clients' })
  expect(calls('GET')).toHaveLength(0) // nothing is asked until he opens it
  await app.user.click(screen.getByRole('button', { name: 'Link for regulars' }))
  await waitFor(() => expect(within(dialog()).getAllByRole('button').length).toBeGreaterThan(1))
  return app
}

it('FE-ADM-65: with no link there is only Make the link; then the link, how long it is on, and how to send it', async () => {
  const { user } = await open()
  expect(within(dialog()).getByText('Anyone who signs up with this link can book straight away, without waiting for you. Send it only to people you know.')).toBeVisible()
  expect(whatsapp()).toBeNull()
  for (const name of ['Copy link', 'Turn off', 'Turn on', 'Make a new link']) noButton(name)
  await user.click(button('Make the link'))
  await waitFor(() => expect(shown()).toHaveValue(urlOf(LINK.code)))
  expect(within(dialog()).getByText('On until Fri 4 Dec')).toBeVisible()
  expect(whatsapp()).toBeVisible()
  expect(button('Copy link')).toBeVisible()
  noButton('Make the link')
  expect(calls('POST')).toHaveLength(1)
})

it('FE-ADM-66: Send on WhatsApp opens WhatsApp with the message, the link last', async () => {
  link = LINK
  await open()
  const a = whatsapp()
  const href = new URL(a.href)
  expect(href.origin + href.pathname).toBe('https://wa.me/')
  expect(href.searchParams.get('text')).toBe(`Hi, it's Teion. You can now book with me online. Make your account here: ${urlOf(LINK.code)}`)
  expect(a).toHaveAttribute('target', '_blank')
  expect(a.getAttribute('rel')).toContain('noopener')
  expect([...dialog().querySelectorAll('.adm-btn--primary')]).toEqual([a])
})

describe('FE-ADM-67: copying', () => {
  it('copies the link and says so', async () => {
    link = LINK
    const { user } = await open()
    await user.click(button('Copy link'))
    expect(await within(dialog()).findByRole('status')).toHaveTextContent('Copied')
    expect(await navigator.clipboard.readText()).toBe(urlOf(LINK.code))
  })

  it.each(['refused', 'missing'])('when copying is %s it says so and selects the link', async (how) => {
    link = LINK
    const { user } = await open()
    if (how === 'refused') vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('no'))
    else vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue(undefined)
    await user.click(button('Copy link'))
    expect(await within(dialog()).findByText("Couldn't copy it. The link is selected, so you can copy it yourself.")).toBeVisible()
    expect(shown()).toHaveFocus()
    expect([shown().selectionStart, shown().selectionEnd]).toEqual([0, urlOf(LINK.code).length])
  })
})

describe('FE-ADM-68: off and on', () => {
  it('Turn off hides the link and how to send it; Turn on brings the same one back', async () => {
    link = LINK
    const { user } = await open()
    await user.click(button('Turn off'))
    expect(await within(dialog()).findByText('Off. Nobody can use it until you turn it on.')).toBeVisible()
    expect(whatsapp()).toBeNull()
    noButton('Copy link')
    await user.click(button('Turn on'))
    await waitFor(() => expect(shown()).toHaveValue(urlOf(LINK.code)))
    expect([calls('POST', '/off').length, calls('POST', '/on').length]).toEqual([1, 1])
  })

  it('one that ran out says when', async () => {
    link = regularsLinkFixture({ works: false, expiresAt: '2026-11-03T14:30:00.000Z' })
    await open()
    expect(within(dialog()).getByText('It stopped on Tue 3 Nov. Turn it on for another 30 days.')).toBeVisible()
    expect(button('Turn on')).toBeVisible()
  })
})

describe('FE-ADM-69: a new link', () => {
  it('asks first; Keep this one changes nothing, Make a new link replaces it', async () => {
    link = LINK
    const { user } = await open()
    await user.click(button('Make a new link'))
    expect(within(dialog()).getByText("The old link will stop working for anyone who hasn't used it yet.")).toBeVisible()
    noButton('Close') // Keep this one is the way back
    await user.click(button('Keep this one'))
    expect(shown()).toHaveValue(urlOf(LINK.code))
    expect(calls('POST')).toHaveLength(0)

    await user.click(button('Make a new link'))
    await user.click(button('Make a new link'))
    await waitFor(() => expect(shown()).toHaveValue(urlOf(NEXT)))
    expect(calls('POST')).toHaveLength(1)
  })

  it('a refused write says why and keeps the old link', async () => {
    link = LINK
    server.use(http.post(PATH, () => HttpResponse.json({ error: { code: 'INTERNAL' } }, { status: 500 })))
    const { user } = await open()
    await user.click(button('Make a new link'))
    await user.click(button('Make a new link'))
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent('Something went wrong on our side.')
    await user.click(button('Keep this one'))
    expect(shown()).toHaveValue(urlOf(LINK.code))
  })
})

// Final review: he must never be shown a dead link as if it worked
describe('FE-ADM-72: the link on screen is the one that works', () => {
  const replace = async (user) => {
    await user.click(button('Make a new link'))
    await user.click(button('Make a new link'))
  }
  const broken = () => HttpResponse.json({ error: { code: 'INTERNAL' } }, { status: 500 })

  it('a new link shows even when reading it again fails', async () => {
    link = LINK
    const { user } = await open()
    server.use(http.get(PATH, broken))
    await replace(user)
    await waitFor(() => expect(shown()).toHaveValue(urlOf(NEXT)))
    expect(within(dialog()).queryByRole('alert')).toBeNull()
  })

  it('when the answer is lost, Keep this one shows the link the server has', async () => {
    link = LINK
    const { user } = await open()
    server.use(
      http.post(PATH, () => {
        link = regularsLinkFixture({ code: NEXT })
        return HttpResponse.error()
      }),
    )
    await replace(user)
    expect(await within(dialog()).findByRole('alert')).toBeVisible()
    await user.click(button('Keep this one'))
    expect(shown()).toHaveValue(urlOf(NEXT))
  })

  it('when the answer is lost and it cannot be read either, there is nothing to send until Try again works', async () => {
    link = LINK
    const { user } = await open()
    server.use(http.get(PATH, broken), http.post(PATH, () => HttpResponse.error()))
    await replace(user)
    await within(dialog()).findByRole('alert', {}, { timeout: 10_000 })
    await user.click(button('Keep this one'))
    expect(whatsapp()).toBeNull()
    noButton('Copy link')
    server.use(http.get(PATH, () => HttpResponse.json({ link })))
    await user.click(button('Try again'))
    await waitFor(() => expect(shown()).toHaveValue(urlOf(LINK.code)))
    expect(within(dialog()).queryByRole('alert')).toBeNull()
  }, 20_000)
})

it('FE-ADM-65: if the link cannot be read it says so, and never offers to make one', async () => {
  server.use(http.get(PATH, () => HttpResponse.json({ error: { code: 'INTERNAL' } }, { status: 500 })))
  pinDate(ADMIN_NOW)
  const { user } = renderApp('/admin/clients')
  await screen.findByRole('heading', { level: 1, name: 'Clients' })
  await user.click(screen.getByRole('button', { name: 'Link for regulars' }))
  expect(await screen.findByRole('dialog')).toBeVisible()
  expect(await within(dialog()).findByRole('alert', {}, { timeout: 8000 })).toBeVisible()
  noButton('Make the link')
}, 12_000)

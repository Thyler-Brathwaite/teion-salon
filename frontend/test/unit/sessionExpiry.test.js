import { describe, expect, it, vi } from 'vitest'
import { createSessionExpiryHandler } from '../../src/auth/sessionExpiry.js'

function setup(location) {
  const endSession = vi.fn(() => Promise.resolve())
  const navigate = vi.fn()
  const loc = { ...location }
  const handler = createSessionExpiryHandler({ endSession, navigate, getLocation: () => loc })
  return { endSession, navigate, handler, loc }
}

describe('session expiry handler', () => {
  it('FE-AUTH-08b: runs once for two calls in the same tick, then navigates with the return path', async () => {
    const { endSession, navigate, handler } = setup({ pathname: '/book', search: '?service=X' })
    handler(new Error('a'))
    handler(new Error('b'))
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledTimes(1))
    expect(endSession).toHaveBeenCalledTimes(1)
    expect(navigate).toHaveBeenCalledWith('/sign-in?redirect_url=%2Fbook%3Fservice%3DX&reason=expired', {
      replace: true,
    })
  })

  it('ignores calls on the sign-in page', async () => {
    const { endSession, navigate, handler } = setup({ pathname: '/sign-in', search: '' })
    handler(new Error('a'))
    await Promise.resolve()
    expect(endSession).not.toHaveBeenCalled()
    expect(navigate).not.toHaveBeenCalled()
  })

  it('ignores calls on the sign-up page', async () => {
    const { endSession, handler } = setup({ pathname: '/sign-up/verify', search: '' })
    handler(new Error('a'))
    await Promise.resolve()
    expect(endSession).not.toHaveBeenCalled()
  })

  it('runs again after the first run has settled', async () => {
    const { endSession, navigate, handler, loc } = setup({ pathname: '/book', search: '' })
    handler(new Error('a'))
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledTimes(1))
    loc.pathname = '/account'
    handler(new Error('b'))
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledTimes(2))
    expect(endSession).toHaveBeenCalledTimes(2)
    expect(navigate).toHaveBeenLastCalledWith('/sign-in?redirect_url=%2Faccount&reason=expired', { replace: true })
  })
})

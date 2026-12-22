import { renderHook } from '@testing-library/react'
import { useSession } from '../../src/auth/session.jsx'
import { setTestSession } from '../support/fakeSession.jsx'
import { API, requests } from '../support/server.js'

it('test mode swaps the Clerk session for the fake', () => {
  setTestSession({ user: { id: 'user_ret' } })
  const { result } = renderHook(() => useSession())
  expect(result.current).toMatchObject({ isLoaded: true, isSignedIn: true, userId: 'user_ret' })
})

it('MSW answers GET /me with the fixture', async () => {
  const body = await (await fetch(`${API}/me`)).json()
  expect(body.user.isOwner).toBe(false)
  expect(requests).toEqual([{ method: 'GET', path: '/api/v1/me' }])
})

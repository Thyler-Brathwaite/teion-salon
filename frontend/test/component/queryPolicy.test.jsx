import { useMutation } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { createMemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App.jsx'
import { useApi } from '../../src/api/ApiProvider.jsx'
import { useMe } from '../../src/api/endpoints/me.js'
import { messageFor } from '../../src/api/errors.js'
import { createQueryClient } from '../../src/api/queryClient.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { API, requests, server } from '../support/server.js'

function MeProbe() {
  const { error, isPending } = useMe()
  return <p>{isPending ? 'loading' : error ? messageFor(error) : 'ok'}</p>
}

function MutationProbe() {
  const api = useApi()
  const m = useMutation({ mutationFn: () => api.post('/me/standby', {}) })
  return (
    <button type="button" onClick={() => m.mutate()}>
      go {m.isError ? 'failed' : ''}
    </button>
  )
}

function renderProbe(Probe) {
  const router = createMemoryRouter([{ path: '/', element: <Probe /> }])
  render(<App router={router} queryClient={createQueryClient()} />)
}

const apiCalls = (method) => requests.filter((r) => r.method === method && r.path === '/api/v1/me')

describe('query policy (FE-API-12)', () => {
  beforeEach(() => {
    setTestSession({ user: { id: 'user_ret' } })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('retries a 503 twice, then shows the generic message', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    server.use(http.get(`${API}/me`, () => HttpResponse.json({ error: { code: 'INTERNAL' } }, { status: 503 })))
    renderProbe(MeProbe)
    expect(
      await screen.findByText('Something went wrong on our side. Please try again in a minute.', {}, { timeout: 15000 }),
    ).toBeVisible()
    expect(apiCalls('GET')).toHaveLength(3)
  }, 20000)

  it('does not retry a 429', async () => {
    server.use(http.get(`${API}/me`, () => HttpResponse.json({ error: { code: 'RATE_LIMITED' } }, { status: 429 })))
    renderProbe(MeProbe)
    await vi.waitFor(() => expect(screen.queryByText('loading')).not.toBeInTheDocument())
    expect(apiCalls('GET')).toHaveLength(1)
  })

  it('never retries a mutation', async () => {
    server.use(
      http.post(`${API}/me/standby`, () => HttpResponse.json({ error: { code: 'INTERNAL' } }, { status: 503 })),
    )
    renderProbe(MutationProbe)
    ;(await screen.findByRole('button')).click()
    await screen.findByText(/failed/)
    expect(requests.filter((r) => r.method === 'POST')).toHaveLength(1)
  })
})

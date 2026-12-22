import { http, HttpResponse, delay } from 'msw'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApiClient } from '../../src/api/client.js'
import { ApiError } from '../../src/api/errors.js'
import { API, requests, server } from '../support/server.js'

function make(overrides = {}) {
  const getToken = vi.fn(async (o) => (o?.skipCache ? 'token-2' : 'token-1'))
  const onSignedOut = vi.fn()
  const client = createApiClient({ baseUrl: API, getToken, onSignedOut, ...overrides })
  return { client, getToken, onSignedOut }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('FE-API-01 bearer token', () => {
  it('sends Authorization with the token', async () => {
    let auth
    server.use(
      http.get(`${API}/x`, ({ request }) => {
        auth = request.headers.get('authorization')
        return HttpResponse.json({ ok: true })
      }),
    )
    await make().client.get('/x')
    expect(auth).toBe('Bearer token-1')
  })

  it('sends no Authorization when there is no token', async () => {
    let auth = 'unset'
    server.use(
      http.get(`${API}/x`, ({ request }) => {
        auth = request.headers.get('authorization')
        return HttpResponse.json({ ok: true })
      }),
    )
    await make({ getToken: async () => null }).client.get('/x')
    expect(auth).toBeNull()
  })
})

describe('FE-API-02 body and content type', () => {
  it('posts JSON', async () => {
    let ct, text
    server.use(
      http.post(`${API}/x`, async ({ request }) => {
        ct = request.headers.get('content-type')
        text = await request.text()
        return HttpResponse.json({ ok: true })
      }),
    )
    await make().client.post('/x', { a: 1 })
    expect(ct).toBe('application/json')
    expect(text).toBe('{"a":1}')
  })

  it('a get has no body and no content type', async () => {
    let ct = 'unset'
    let text
    server.use(
      http.get(`${API}/x`, async ({ request }) => {
        ct = request.headers.get('content-type')
        text = await request.text()
        return HttpResponse.json({})
      }),
    )
    await make().client.get('/x')
    expect(ct).toBeNull()
    expect(text).toBe('')
  })
})

describe('FE-API-03 idempotency key and header set', () => {
  it('sends the key only when given, and only allowed headers', async () => {
    const seen = []
    server.use(
      http.post(`${API}/x`, ({ request }) => {
        seen.push(Object.fromEntries(request.headers.entries()))
        return HttpResponse.json({})
      }),
    )
    const { client } = make()
    await client.post('/x', { a: 1 })
    await client.post('/x', { a: 1 }, { idempotencyKey: 'k1' })
    expect(seen[0]['idempotency-key']).toBeUndefined()
    expect(seen[1]['idempotency-key']).toBe('k1')
    const allowed = ['authorization', 'content-type', 'idempotency-key']
    for (const h of seen) {
      const names = Object.keys(h).filter((n) => n !== 'accept')
      for (const n of names) expect(allowed).toContain(n)
    }
  })
})

describe('FE-API-04 error envelope', () => {
  it('maps the envelope to ApiError', async () => {
    server.use(
      http.post(`${API}/x`, () =>
        HttpResponse.json(
          { error: { code: 'SLOT_UNAVAILABLE', message: 'Taken', details: { a: 1 }, requestId: 'r1' } },
          { status: 409 },
        ),
      ),
    )
    const err = await make()
      .client.post('/x', {})
      .catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({
      status: 409,
      code: 'SLOT_UNAVAILABLE',
      message: 'Taken',
      details: { a: 1 },
      requestId: 'r1',
    })
  })

  it('falls back to the X-Request-Id header', async () => {
    server.use(
      http.get(`${API}/x`, () =>
        HttpResponse.json({ error: { code: 'NOT_FOUND' } }, { status: 404, headers: { 'X-Request-Id': 'r2' } }),
      ),
    )
    const err = await make()
      .client.get('/x')
      .catch((e) => e)
    expect(err.requestId).toBe('r2')
  })
})

describe('FE-API-05 Retry-After', () => {
  it('reads the header as a number', async () => {
    server.use(
      http.get(`${API}/x`, () =>
        HttpResponse.json({ error: { code: 'RATE_LIMITED' } }, { status: 429, headers: { 'Retry-After': '24' } }),
      ),
    )
    const err = await make()
      .client.get('/x')
      .catch((e) => e)
    expect(err.retryAfter).toBe(24)
  })

  it('is null without the header', async () => {
    server.use(http.get(`${API}/x`, () => HttpResponse.json({ error: { code: 'RATE_LIMITED' } }, { status: 429 })))
    const err = await make()
      .client.get('/x')
      .catch((e) => e)
    expect(err.retryAfter).toBeNull()
  })
})

describe('FE-API-06 401 handling', () => {
  it('retries once with a fresh token and succeeds', async () => {
    let n = 0
    server.use(
      http.get(`${API}/x`, () =>
        n++ === 0
          ? HttpResponse.json({ error: { code: 'UNAUTHENTICATED' } }, { status: 401 })
          : HttpResponse.json({ ok: true }),
      ),
    )
    const { client, getToken, onSignedOut } = make()
    await expect(client.get('/x')).resolves.toEqual({ ok: true })
    expect(getToken.mock.calls.map((c) => c[0])).toEqual([undefined, { skipCache: true }])
    expect(onSignedOut).not.toHaveBeenCalled()
  })

  it('signs out after two 401s', async () => {
    server.use(
      http.get(`${API}/x`, () => HttpResponse.json({ error: { code: 'UNAUTHENTICATED' } }, { status: 401 })),
    )
    const { client, onSignedOut } = make()
    const err = await client.get('/x').catch((e) => e)
    expect(err.code).toBe('UNAUTHENTICATED')
    expect(onSignedOut).toHaveBeenCalledTimes(1)
    expect(onSignedOut).toHaveBeenCalledWith(err)
    expect(requests.filter((r) => r.path.endsWith('/x'))).toHaveLength(2)
  })

  it('FE-API-06b (Review Focus 3): does not retry or sign out when there was no token', async () => {
    server.use(
      http.get(`${API}/x`, () => HttpResponse.json({ error: { code: 'UNAUTHENTICATED' } }, { status: 401 })),
    )
    const { client, onSignedOut } = make({ getToken: async () => null })
    const err = await client.get('/x').catch((e) => e)
    expect(err.code).toBe('UNAUTHENTICATED')
    expect(requests.filter((r) => r.path.endsWith('/x'))).toHaveLength(1)
    expect(onSignedOut).not.toHaveBeenCalled()
  })
})

describe('FE-API-07 network errors and time limits', () => {
  it('reports NETWORK_ERROR', async () => {
    server.use(http.get(`${API}/x`, () => HttpResponse.error()))
    const err = await make()
      .client.get('/x')
      .catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ status: 0, code: 'NETWORK_ERROR' })
  })

  it('reports TIMEOUT for a get after 15 s', async () => {
    vi.useFakeTimers()
    server.use(http.get(`${API}/x`, () => delay('infinite')))
    const p = make()
      .client.get('/x')
      .catch((e) => e)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(await p).toMatchObject({ status: 0, code: 'TIMEOUT' })
  })

  it('a post times out at 25 s and not at 15 s', async () => {
    vi.useFakeTimers()
    server.use(http.post(`${API}/x`, () => delay('infinite')))
    let settled = null
    const p = make()
      .client.post('/x', {})
      .catch((e) => e)
      .then((e) => (settled = e))
    await vi.advanceTimersByTimeAsync(15_000)
    expect(settled).toBeNull()
    await vi.advanceTimersByTimeAsync(10_000)
    await p
    expect(settled).toMatchObject({ status: 0, code: 'TIMEOUT' })
  })
})

describe('FE-API-07b (Review Focus 2) caller abort', () => {
  it('re-throws an AbortError, not an ApiError', async () => {
    server.use(http.get(`${API}/x`, () => delay('infinite')))
    const ctrl = new AbortController()
    const p = make()
      .client.get('/x', { signal: ctrl.signal })
      .catch((e) => e)
    setTimeout(() => ctrl.abort(), 20)
    const err = await p
    expect(err).not.toBeInstanceOf(ApiError)
    expect(err.name).toBe('AbortError')
  })
})

describe('FE-API-08 odd responses', () => {
  it('returns null for 204', async () => {
    server.use(http.delete(`${API}/x`, () => new HttpResponse(null, { status: 204 })))
    await expect(make().client.del('/x')).resolves.toBeNull()
  })

  it('maps a non-JSON 502 to INTERNAL', async () => {
    server.use(http.get(`${API}/x`, () => new HttpResponse('Bad Gateway', { status: 502 })))
    const err = await make()
      .client.get('/x')
      .catch((e) => e)
    expect(err).toMatchObject({ status: 502, code: 'INTERNAL' })
  })
})

describe('FE-API-09 query string', () => {
  it('encodes values and skips undefined', async () => {
    let url
    server.use(
      http.get(`${API}/availability/day`, ({ request }) => {
        url = new URL(request.url)
        return HttpResponse.json({})
      }),
    )
    await make().client.get('/availability/day', {
      query: { serviceId: 'a b', date: '2026-11-04', x: undefined },
    })
    expect(url.pathname).toBe('/api/v1/availability/day')
    expect(url.search).toBe('?serviceId=a+b&date=2026-11-04')
  })
})

describe('FE-API-07b stalled response bodies', () => {
  const stalled = (status = 200) =>
    new HttpResponse(
      new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode('{'))
        },
      }),
      { status, headers: { 'Content-Type': 'application/json' } },
    )

  it('a 200 whose body never finishes times out', async () => {
    vi.useFakeTimers()
    server.use(http.get(`${API}/x`, () => stalled()))
    const p = make()
      .client.get('/x')
      .catch((e) => e)
    await vi.advanceTimersByTimeAsync(15_001)
    expect(await p).toMatchObject({ status: 0, code: 'TIMEOUT' })
  })

  it('a 500 whose body never finishes times out, not INTERNAL', async () => {
    vi.useFakeTimers()
    server.use(http.get(`${API}/x`, () => stalled(500)))
    const p = make()
      .client.get('/x')
      .catch((e) => e)
    await vi.advanceTimersByTimeAsync(15_001)
    expect(await p).toMatchObject({ status: 0, code: 'TIMEOUT' })
  })

  it('a caller abort during the body read throws AbortError', async () => {
    server.use(http.get(`${API}/x`, () => stalled()))
    const ctrl = new AbortController()
    const p = make()
      .client.get('/x', { signal: ctrl.signal })
      .catch((e) => e)
    setTimeout(() => ctrl.abort(), 50)
    const err = await p
    expect(err).not.toBeInstanceOf(ApiError)
    expect(err.name).toBe('AbortError')
  })
})

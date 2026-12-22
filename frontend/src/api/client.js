import { ApiError } from './errors.js'

function withQuery(url, query) {
  if (!query) return url
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null) params.append(k, String(v))
  }
  const qs = params.toString()
  return qs ? `${url}?${qs}` : url
}

// Reads the body as JSON. A body that is not JSON gives null; an abort rejects.
async function readJson(res, signal) {
  const aborted = new Promise((_, reject) => {
    const fail = () => reject(new DOMException('Aborted', 'AbortError'))
    if (signal.aborted) fail()
    else signal.addEventListener('abort', fail, { once: true })
  })
  aborted.catch(() => {})
  const text = await Promise.race([res.text(), aborted])
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

export function createApiClient({ baseUrl, getToken, onSignedOut }) {
  async function request(method, path, { query, body, idempotencyKey, signal, timeoutMs } = {}) {
    const url = withQuery(`${baseUrl}${path}`, query)
    const limit = timeoutMs ?? (method === 'GET' ? 15_000 : 25_000)

    // One controller per request: aborted by the time limit or by the caller's signal.
    const controller = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, limit)
    const onCallerAbort = () => controller.abort()
    if (signal?.aborted) controller.abort()
    else signal?.addEventListener('abort', onCallerAbort, { once: true })

    let hadToken = false
    const send = async (fresh) => {
      const headers = { Accept: 'application/json' }
      const token = await getToken(fresh ? { skipCache: true } : undefined)
      if (token) {
        hadToken = true
        headers.Authorization = `Bearer ${token}`
      }
      if (body !== undefined) headers['Content-Type'] = 'application/json'
      if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey
      return fetch(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      })
    }

    let res
    let data = null
    try {
      res = await send(false)
      if (res.status === 401 && hadToken) res = await send(true)
      if (res.status !== 204) data = await readJson(res, controller.signal)
    } catch (e) {
      if (signal?.aborted) throw signal.reason ?? e
      throw new ApiError({ status: 0, code: timedOut ? 'TIMEOUT' : 'NETWORK_ERROR' })
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onCallerAbort)
    }

    if (res.status === 204) return null
    if (res.ok) return data
    const e = data?.error ?? {}
    const err = new ApiError({
      status: res.status,
      code: e.code ?? 'INTERNAL',
      message: e.message,
      details: e.details,
      requestId: e.requestId ?? res.headers.get('X-Request-Id'),
      retryAfter: Number(res.headers.get('Retry-After')) || null,
    })
    if (res.status === 401 && hadToken) onSignedOut(err)
    throw err
  }

  return {
    get: (p, o) => request('GET', p, o),
    post: (p, b, o) => request('POST', p, { ...o, body: b }),
    put: (p, b, o) => request('PUT', p, { ...o, body: b }),
    patch: (p, b, o) => request('PATCH', p, { ...o, body: b }),
    del: (p, o) => request('DELETE', p, o),
  }
}

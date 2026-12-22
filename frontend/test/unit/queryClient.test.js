import { describe, expect, it } from 'vitest'
import { createQueryClient, shouldRetryQuery } from '../../src/api/queryClient.js'

describe('shouldRetryQuery', () => {
  it.each([
    [0, { status: 0 }],
    [1, { status: 503 }],
    [1, { status: 500 }],
  ])('retries (%i, %o)', (count, error) => {
    expect(shouldRetryQuery(count, error)).toBe(true)
  })

  it.each([
    [2, { status: 503 }],
    [0, { status: 404 }],
    [0, { status: 429 }],
    [0, new Error()],
  ])('does not retry (%i, %o)', (count, error) => {
    expect(shouldRetryQuery(count, error)).toBe(false)
  })
})

describe('createQueryClient', () => {
  it('uses the agreed defaults', () => {
    expect(createQueryClient().getDefaultOptions()).toMatchObject({
      queries: { staleTime: 30000, gcTime: 300000, refetchOnWindowFocus: false },
      mutations: { retry: false },
    })
  })
})

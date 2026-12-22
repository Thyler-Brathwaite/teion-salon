import { QueryClient } from '@tanstack/react-query'

// Retry only network failures and 5xx, at most twice. Anything else is the server's answer.
export function shouldRetryQuery(failureCount, error) {
  return failureCount < 2 && (error?.status === 0 || error?.status >= 500)
}

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: 30_000, gcTime: 300_000, refetchOnWindowFocus: false, retry: shouldRetryQuery },
      mutations: { retry: false },
    },
  })
}

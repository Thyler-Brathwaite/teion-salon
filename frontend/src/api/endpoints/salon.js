import { useQuery } from '@tanstack/react-query'
import { useApi } from '../ApiProvider.jsx'
import { queryKeys } from '../queryKeys.js'
import { shouldRetryQuery } from '../queryClient.js'

// { enabled: false } only reads what another part of the page already fetched (the footer, small fixes final:
// /privacy and a loading session make no API call, FE-PRIV-01, FE-AUTH-05)
export function useSalon({ enabled = true } = {}) {
  const api = useApi()
  return useQuery({
    queryKey: queryKeys.salon,
    queryFn: ({ signal }) => api.get('/salon', { signal }),
    staleTime: 5 * 60_000,
    retry: shouldRetryQuery,
    enabled,
  })
}

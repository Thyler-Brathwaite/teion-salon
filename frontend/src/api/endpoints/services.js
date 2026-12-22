import { useQuery } from '@tanstack/react-query'
import { useApi } from '../ApiProvider.jsx'
import { queryKeys } from '../queryKeys.js'
import { shouldRetryQuery } from '../queryClient.js'

export function useServices({ kind } = {}) {
  const api = useApi()
  return useQuery({
    queryKey: queryKeys.services(kind ?? 'all'),
    queryFn: ({ signal }) => api.get(kind ? `/services?kind=${encodeURIComponent(kind)}` : '/services', { signal }),
    staleTime: 5 * 60_000,
    retry: shouldRetryQuery,
  })
}

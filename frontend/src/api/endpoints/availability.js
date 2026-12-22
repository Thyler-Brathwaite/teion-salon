import { useQuery } from '@tanstack/react-query'
import { useApi } from '../ApiProvider.jsx'
import { queryKeys } from '../queryKeys.js'
import { shouldRetryQuery } from '../queryClient.js'

// Advisory only: the server re-checks everything on submit (10 §8).
const monthQuery = (api, serviceId, month) => ({
  queryKey: queryKeys.availabilityMonth(serviceId, month),
  queryFn: ({ signal }) => api.get('/availability/month', { query: { serviceId, month }, signal }),
  staleTime: 30_000,
  retry: shouldRetryQuery,
})

// No placeholder data carried from one month to the next: the marks shown always belong to
// the month on screen (Review Focus 2).
export function useMonthAvailability({ serviceId, month }) {
  const api = useApi()
  return useQuery({ ...monthQuery(api, serviceId, month), enabled: Boolean(serviceId && month) })
}

export function prefetchMonth(queryClient, api, { serviceId, month }) {
  return queryClient.prefetchQuery(monthQuery(api, serviceId, month))
}

// Day times are never cached: fetched on choosing a day, on focus and after any booking error.
export function useDayAvailability({ serviceId, date }) {
  const api = useApi()
  return useQuery({
    queryKey: queryKeys.availabilityDay(serviceId, date),
    queryFn: ({ signal }) => api.get('/availability/day', { query: { serviceId, date }, signal }),
    enabled: Boolean(serviceId && date),
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: shouldRetryQuery,
  })
}

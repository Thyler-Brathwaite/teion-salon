import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useApi } from '../ApiProvider.jsx'
import { queryKeys } from '../queryKeys.js'
import { shouldRetryQuery } from '../queryClient.js'

// POST /me/appointments answers the customer appointment itself (F4-H). One chair serves every
// service, so a booking makes every availability answer stale, and /me's counts change (10 §8).
export function useBookAppointment() {
  const api = useApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ body, idempotencyKey }) => api.post('/me/appointments', body, { idempotencyKey }),
    onSuccess: (appointment) => {
      queryClient.setQueryData(queryKeys.myAppointment(appointment.id), appointment)
      queryClient.invalidateQueries({ queryKey: queryKeys.availability })
      queryClient.invalidateQueries({ queryKey: queryKeys.me, exact: true })
    },
  })
}

export function useMyAppointment(id) {
  const api = useApi()
  return useQuery({
    queryKey: queryKeys.myAppointment(id),
    queryFn: ({ signal }) => api.get(`/me/appointments/${encodeURIComponent(id)}`, { signal }),
    enabled: Boolean(id),
    retry: shouldRetryQuery,
  })
}

// GET /me/appointments, one tab and filter per query, paged by the server's cursor (F5-G). Each row
// seeds its detail's cache (only when empty), so opening it needs no request.
export function useMyAppointments({ scope, from = null, to = null }) {
  const api = useApi()
  const queryClient = useQueryClient()
  return useInfiniteQuery({
    queryKey: queryKeys.myAppointments(scope, from, to),
    queryFn: async ({ pageParam, signal }) => {
      const page = await api.get('/me/appointments', { query: { scope, from, to, limit: 20, cursor: pageParam }, signal })
      for (const row of page.data) {
        if (queryClient.getQueryData(queryKeys.myAppointment(row.id)) === undefined) {
          queryClient.setQueryData(queryKeys.myAppointment(row.id), row)
        }
      }
      return page
    },
    initialPageParam: null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    staleTime: 0,
    retry: shouldRetryQuery,
  })
}

// POST /me/appointments/:id/cancel answers the customer appointment itself (F5-J). The freed time
// makes every availability answer stale, and /me's counts and lists change.
export function useCancelAppointment() {
  const api = useApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, body, idempotencyKey }) => api.post(`/me/appointments/${encodeURIComponent(id)}/cancel`, body, { idempotencyKey }),
    onSuccess: (appointment) => {
      queryClient.setQueryData(queryKeys.myAppointment(appointment.id), appointment)
      queryClient.invalidateQueries({
        queryKey: ['me'],
        predicate: (q) => !(q.queryKey[1] === 'appointment' && q.queryKey[2] === appointment.id),
      })
      queryClient.invalidateQueries({ queryKey: queryKeys.availability })
    },
  })
}

// The client's confirmed upcoming appointments, read fresh, for the unknown-outcome check (F5-Q).
export async function fetchUpcomingConfirmed(api) {
  const page = await api.get('/me/appointments', { query: { scope: 'upcoming', status: 'confirmed', limit: 100 } })
  return page.data
}

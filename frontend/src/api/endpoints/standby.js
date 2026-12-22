import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useApi } from '../ApiProvider.jsx'
import { queryKeys } from '../queryKeys.js'
import { shouldRetryQuery } from '../queryClient.js'

// GET /me/standby answers only live entries; the server filters expired ones (FE-SBY-07).
export function useMyStandby() {
  const api = useApi()
  return useQuery({
    queryKey: queryKeys.myStandby,
    queryFn: async ({ signal }) => (await api.get('/me/standby', { signal })).data,
    staleTime: 0,
    retry: shouldRetryQuery,
  })
}

export function useJoinStandby() {
  const api = useApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ body, idempotencyKey }) => api.post('/me/standby', body, { idempotencyKey }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.myStandby }),
  })
}

export function useLeaveStandby() {
  const api = useApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id) => api.del(`/me/standby/${encodeURIComponent(id)}`),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.myStandby }),
  })
}

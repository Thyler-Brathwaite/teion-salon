import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSession } from '../../auth/session.jsx'
import { useApi } from '../ApiProvider.jsx'
import { queryKeys } from '../queryKeys.js'

export function useMe() {
  const api = useApi()
  const { isSignedIn } = useSession()
  return useQuery({
    queryKey: queryKeys.me,
    queryFn: ({ signal }) => api.get('/me', { signal }),
    enabled: isSignedIn,
    // Refetch on focus only when the data is more than a minute old.
    refetchOnWindowFocus: (query) => Date.now() - query.state.dataUpdatedAt > 60_000,
  })
}

// POST /me/client-application answers { client }. On success, and when an application already exists,
// /me is asked again before the mutation settles, so the status screen replaces the form (FE-FORM-03/04).
export function useApply() {
  const api = useApi()
  const queryClient = useQueryClient()
  const refreshMe = () => queryClient.invalidateQueries({ queryKey: queryKeys.me })
  return useMutation({
    mutationFn: ({ body, idempotencyKey }) => api.post('/me/client-application', body, { idempotencyKey }),
    onSuccess: refreshMe,
    onError: (error) => (error?.code === 'APPLICATION_EXISTS' ? refreshMe() : undefined),
  })
}

// Whether Teion's link for regulars works (01 §3.58). Asked once: a page someone is filling in must not change
// under them, and the server checks again when they join.
export function useJoinCheck(code) {
  const api = useApi()
  return useQuery({
    queryKey: queryKeys.joinCheck(code),
    queryFn: ({ signal }) => api.post('/regulars-link/check', { code }, { signal }),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })
}

// POST /me/join, for someone who already has a record. /me is asked again before it settles, as useApply does.
export function useJoin() {
  const api = useApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (code) => api.post('/me/join', { code }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.me }),
  })
}

// PATCH /me/profile answers the client shape itself (04 §8.2).
export function useUpdateProfile() {
  const api = useApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body) => api.patch('/me/profile', body),
    onSuccess: (client) => {
      queryClient.setQueryData(queryKeys.me, (old) => (old ? { ...old, client } : old))
      return queryClient.invalidateQueries({ queryKey: queryKeys.me })
    },
  })
}

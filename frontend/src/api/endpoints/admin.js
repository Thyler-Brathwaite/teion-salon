// The owner's API hooks (F7a; contracts in 04 §10). Every key sits under ['admin'] and every write
// invalidates that prefix, so the dashboard shows the change wherever it appears (F7A-D). Admin reads
// refetch when the window regains focus and after 30 s are stale; nothing polls (the cost rule).
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useApi } from '../ApiProvider.jsx'
import { queryKeys } from '../queryKeys.js'

const K = queryKeys.admin
const READ = { staleTime: 30_000, refetchOnWindowFocus: true }
const enc = encodeURIComponent

// Drops empty values, so the query names exactly what was chosen (FE-ADM-05)
const clean = (params) => Object.fromEntries(Object.entries(params ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== ''))

function useRead(key, path, query, options = {}) {
  const api = useApi()
  return useQuery({ queryKey: key, queryFn: ({ signal }) => api.get(path, { query, signal }), ...READ, ...options })
}

function useWrite(send) {
  const api = useApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (vars) => send(api, vars),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: K.all }),
  })
}

export const useAdminSummary = () => useRead(K.summary, '/admin/summary')

// One page (Today's lists) or, with { infinite: true }, "Load more" by the server's cursor (FE-ADM-07)
// fresh: read again whenever a component using it mounts (the closure conflict list, final review)
export function useAdminAppointments(params, { infinite = false, enabled = true, fresh = false } = {}) {
  const api = useApi()
  const query = clean(params)
  const page = useQuery({
    queryKey: K.appointments(query, false),
    queryFn: ({ signal }) => api.get('/admin/appointments', { query, signal }),
    ...READ,
    ...(fresh ? { refetchOnMount: 'always' } : {}),
    enabled: enabled && !infinite,
  })
  const pages = useInfiniteQuery({
    queryKey: K.appointments(query, true),
    queryFn: ({ pageParam, signal }) => api.get('/admin/appointments', { query: { ...query, limit: query.limit ?? 20, cursor: pageParam }, signal }),
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    ...READ,
    enabled: enabled && infinite,
  })
  return infinite ? pages : page
}

export const useAdminAppointment = (id) => useRead(K.appointment(id), `/admin/appointments/${enc(id ?? '')}`, undefined, { enabled: Boolean(id) })

// One service id or a list (Teion's several services, P1-I); a length only when he set one
export function useAdminDay(serviceIds, date, { lengthMinutes = null } = {}) {
  const ids = (Array.isArray(serviceIds) ? serviceIds : [serviceIds]).filter(Boolean)
  const query = clean({ ...(ids.length > 1 ? { serviceIds: ids.join(',') } : { serviceId: ids[0] }), date, lengthMinutes })
  return useRead(K.day(ids, date, lengthMinutes), '/admin/availability/day', query, { enabled: Boolean(ids.length && date), staleTime: 0 })
}

// As the day view: one service id or a list, and the length Teion set (P1-I)
export function useNextOpenings(serviceIds, { lengthMinutes = null } = {}) {
  const ids = (Array.isArray(serviceIds) ? serviceIds : [serviceIds]).filter(Boolean)
  const query = clean({ ...(ids.length > 1 ? { serviceIds: ids.join(',') } : { serviceId: ids[0] }), lengthMinutes, count: 6 })
  return useRead(K.next(ids, lengthMinutes), '/admin/availability/next', query, { enabled: ids.length > 0, staleTime: 0 })
}

export const useAdminServices = () => useRead(K.services, '/admin/services')

// Pricing part 2: the service editor. Each write also refreshes the clients' list (['services'], any kind)
function useServiceWrite(send) {
  const api = useApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (vars) => send(api, vars),
    onSuccess: () => Promise.all([queryClient.invalidateQueries({ queryKey: K.all }), queryClient.invalidateQueries({ queryKey: ['services'] })]),
  })
}
export const useCreateService = () => useServiceWrite((api, body) => api.post('/admin/services', body))
export const useUpdateService = () => useServiceWrite((api, { id, fields, version }) => api.patch(`/admin/services/${enc(id)}`, { ...fields, version }))
export const useMoveService = () => useServiceWrite((api, { id, direction, version }) => api.post(`/admin/services/${enc(id)}/move`, { direction, version }))
export const useArchiveService = () => useServiceWrite((api, id) => api.post(`/admin/services/${enc(id)}/archive`, {}))
export const useRestoreService = () => useServiceWrite((api, id) => api.post(`/admin/services/${enc(id)}/restore`, {}))
export const useDeleteService = () => useServiceWrite((api, id) => api.del(`/admin/services/${enc(id)}`))

export function useAdminClients(params, { enabled = true } = {}) {
  const query = clean(params)
  return useRead(K.clients(query), '/admin/clients', query, { enabled })
}

// The Clients page: Load more by the server's cursor (F7B-M)
export function useClientPages(params) {
  const api = useApi()
  // null: not ready to ask yet (the page waits to know which tab opens first)
  const query = clean({ ...(params ?? {}), limit: 20 })
  return useInfiniteQuery({
    queryKey: K.clients({ ...query, pages: true }),
    queryFn: ({ pageParam, signal }) => api.get('/admin/clients', { query: clean({ ...query, cursor: pageParam }), signal }),
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    ...READ,
    // Follow-up B: a fresh read every time the page or a tab opens (the cached list stays on screen meanwhile)
    staleTime: 0,
    refetchOnMount: 'always',
    enabled: params != null,
  })
}

export const useActiveHolds = () => useRead(K.holds, '/admin/holds', { active: 'true' })
export const useClosures = (from, to) => useRead(K.closures(from, to), '/admin/closures', clean({ from, to }))
export const useOpeningHours = () => useRead(K.hours, '/admin/opening-hours')
export const useAppointmentAudit = (id, { enabled = true } = {}) =>
  useRead(K.audit(id), '/admin/audit', { entityType: 'appointment', entityId: id }, { enabled: enabled && Boolean(id) })

// ---- F7b reads (04 §11) ----
export const useProblems = () => useRead(K.problems, '/admin/problems')
export const useFreed = () => useRead(K.freed, '/admin/freed')
export const useClient = (id) => useRead(K.client(id), `/admin/clients/${enc(id ?? '')}`, undefined, { enabled: Boolean(id) })

// A client's history by scope (upcoming | past), "Load more" by the server's cursor
export function useClientHistory(id, scope) {
  const api = useApi()
  return useInfiniteQuery({
    queryKey: K.clientHistory(id, scope),
    queryFn: ({ pageParam, signal }) => api.get(`/admin/clients/${enc(id)}/appointments`, { query: clean({ scope, limit: 20, cursor: pageParam }), signal }),
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    ...READ,
    enabled: Boolean(id),
  })
}

// Waiting entries only; the page groups them by day (FE-ADM-19)
export function useStandby(params) {
  const query = clean({ status: 'waiting', ...params, limit: 100 })
  // Follow-up B: a fresh read every time the page opens (the cached list stays on screen meanwhile)
  return useRead(K.standby(query), '/admin/standby', query, { refetchOnMount: 'always' })
}
export const useStandbyCandidates = (appointmentId, { enabled = true } = {}) =>
  useRead(K.candidates(appointmentId), `/admin/appointments/${enc(appointmentId ?? '')}/standby-candidates`, undefined, { enabled: enabled && Boolean(appointmentId) })

// Booking someone from the standby list (F7B-L, F7B-O): the entry carries only a short client, so the full
// client (its email decides "Email the client") and the service are read, from the cache when fresh.
export function useBookingLookup() {
  const api = useApi()
  const queryClient = useQueryClient()
  return async ({ clientId, serviceId }) => {
    const [detail, services] = await Promise.all([
      queryClient.fetchQuery({ queryKey: K.client(clientId), queryFn: () => api.get(`/admin/clients/${enc(clientId)}`), staleTime: 30_000 }),
      queryClient.fetchQuery({ queryKey: K.services, queryFn: () => api.get('/admin/services'), staleTime: 30_000 }),
    ])
    return { client: detail.client, service: services.data.find((s) => s.id === serviceId) ?? null }
  }
}

// ---- F7c part 1 reads (04 §10, §12) ----
export const useBookingSettings = () => useRead(K.settings, '/admin/settings/booking')
export const useWindows = () => useRead(K.windows, '/admin/new-client-windows')

// The Activity log (F7C1-K): filters by item and salon days, 50 a page by the server's cursor
export function useAuditPages({ type, from, to } = {}) {
  const api = useApi()
  const query = clean({ entityType: type, from, to, limit: 50 })
  return useInfiniteQuery({
    queryKey: K.activity(query),
    queryFn: ({ pageParam, signal }) => api.get('/admin/audit', { query: clean({ ...query, cursor: pageParam }), signal }),
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    ...READ,
  })
}

// The link for regulars (04 §19): { link: { code, works, expiresAt } | null }. Read when its dialog opens.
export const useRegularsLink = () => useRead(K.regularsLink, '/admin/regulars-link')

// ---- writes ----
export const useUpdateOwnerNotes = () =>
  useWrite((api, { id, ownerNotes, version }) => api.patch(`/admin/appointments/${enc(id)}`, { ownerNotes, version }))
// B6c (F7B-Q): the walk-in takes a key, so a retry after a dropped connection adds no second client
export const useCreateWalkIn = () => useWrite((api, { body, idempotencyKey }) => api.post('/admin/clients', body, { idempotencyKey }))
export const useApproveClient = () => useWrite((api, id) => api.post(`/admin/clients/${enc(id)}/approve`, {}))
export const useOwnerBook = () => useWrite((api, { body, idempotencyKey }) => api.post('/admin/appointments', body, { idempotencyKey }))
export const useReschedule = () =>
  useWrite((api, { id, body, idempotencyKey }) => api.post(`/admin/appointments/${enc(id)}/reschedule`, body, { idempotencyKey }))
export const useOwnerCancel = () =>
  useWrite((api, { id, body, idempotencyKey }) => api.post(`/admin/appointments/${enc(id)}/cancel`, body, { idempotencyKey }))
// outcome: 'complete' | 'no-show' (the route's own path)
export const useMarkOutcome = () => useWrite((api, { id, outcome }) => api.post(`/admin/appointments/${enc(id)}/${outcome}`, {}))
export const useReleaseHold = () => useWrite((api, id) => api.post(`/admin/holds/${enc(id)}/release`, {}))
export const useRetryEmail = () => useWrite((api, id) => api.post(`/admin/notifications/${enc(id)}/retry`, {}))

// ---- F7b writes (04 §11) ----
export const useMarkSeen = () => useWrite((api, id) => api.post(`/admin/problems/${enc(id)}/seen`, {}))
export const useRetryEmailsByCause = () => useWrite((api, cause) => api.post('/admin/notifications/retry', { cause }))
export const useUpdateClient = () => useWrite((api, { id, fields, version }) => api.patch(`/admin/clients/${enc(id)}`, { ...fields, version }))
export const useClientStatus = () => useWrite((api, { id, status, reason }) => api.post(`/admin/clients/${enc(id)}/status`, { status, reason }))
export const useClientTier = () => useWrite((api, { id, tier }) => api.post(`/admin/clients/${enc(id)}/tier`, { tier }))
export const useRejectClient = () => useWrite((api, { id, reason }) => api.post(`/admin/clients/${enc(id)}/reject`, reason ? { reason } : {}))
export const useLinkClient = () => useWrite((api, { id, fromClientId }) => api.post(`/admin/clients/${enc(id)}/link`, { fromClientId }))
export const useAddStandby = () => useWrite((api, { body, idempotencyKey }) => api.post('/admin/standby', body, { idempotencyKey }))
export const useRemoveStandby = () => useWrite((api, id) => api.del(`/admin/standby/${enc(id)}`))
export const useCreateHold = () => useWrite((api, { body, idempotencyKey }) => api.post('/admin/holds', body, { idempotencyKey }))
export const useExtendHold = () => useWrite((api, id) => api.post(`/admin/holds/${enc(id)}/extend`, {}))

// The link for regulars: make (or replace) it; turn it 'on' or 'off'
// The answer is the link itself, so it is shown as it is; after an error (the change may still have happened) the
// link is read again. Either way he never sends a link that has stopped.
function useLinkWrite(send) {
  const api = useApi()
  const queryClient = useQueryClient()
  const isLink = (q) => q.queryKey[1] === K.regularsLink[1]
  return useMutation({
    mutationFn: (vars) => send(api, vars),
    onSuccess: async (answer) => {
      await queryClient.cancelQueries({ queryKey: K.regularsLink }) // an older read must not land on top
      queryClient.setQueryData(K.regularsLink, answer)
      return queryClient.invalidateQueries({ queryKey: K.all, predicate: (q) => !isLink(q) })
    },
    onError: () => queryClient.invalidateQueries({ queryKey: K.regularsLink }),
  })
}
export const useMakeRegularsLink = () => useLinkWrite((api) => api.post('/admin/regulars-link', {}))
export const useTurnRegularsLink = () => useLinkWrite((api, to) => api.post(`/admin/regulars-link/${to}`, {}))

// ---- F7c part 1 writes (Schedule) ----
export const useSaveOpeningHours = () => useWrite((api, { days, version }) => api.put('/admin/opening-hours', { days, version }))
export const useSaveBookingSettings = () => useWrite((api, body) => api.put('/admin/settings/booking', body))
export const useCreateClosure = () => useWrite((api, { body, idempotencyKey }) => api.post('/admin/closures', body, { idempotencyKey }))
export const useDeleteClosure = () => useWrite((api, id) => api.del(`/admin/closures/${enc(id)}`))
export const useKeepHolidayOpen = () => useWrite((api, date) => api.post(`/admin/holidays/${enc(date)}/keep-open`))
export const useCreateWindow = () => useWrite((api, body) => api.post('/admin/new-client-windows', body))
export const useUpdateWindow = () => useWrite((api, { id, fields, version }) => api.patch(`/admin/new-client-windows/${enc(id)}`, { ...fields, version }))
export const useDeleteWindow = () => useWrite((api, id) => api.del(`/admin/new-client-windows/${enc(id)}`))

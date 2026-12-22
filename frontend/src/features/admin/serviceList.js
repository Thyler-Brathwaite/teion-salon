// Pricing part 2: how the owner's service list is grouped and read (P2-I). Shared by the Services screen and
// the Book sheet's service step (P2-K), so both read the same way.
import { GROUPS } from '../../content/serviceGroups.js'
import { formatServicePrice } from '../../lib/price.js'
import { formatDurationRange } from '../../lib/salonTime.js'
import { SERVICES_COPY as C } from './servicesCopy.js'

const byOrder = (a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0)

// { sections: [{ key, name, services }], archived: [service] }: the 7 groups in their order, then the
// consultation(s), then services with no known group; empty sections dropped. The server already sorts by
// displayOrder; it is sorted again so an optimistic or stale list still reads in order.
export function serviceSections(list) {
  const rows = [...(list ?? [])].sort(byOrder)
  const live = rows.filter((s) => !s.archivedAt)
  const known = new Set(GROUPS.map((g) => g.key))
  const services = live.filter((s) => s.kind !== 'consultation')
  const sections = [
    ...GROUPS.map((g) => ({ key: g.key, name: g.name, services: services.filter((s) => s.group === g.key) })),
    { key: 'consultation', name: C.consultation, services: live.filter((s) => s.kind === 'consultation') },
    { key: 'other', name: C.other, services: services.filter((s) => !known.has(s.group)) },
  ].filter((section) => section.services.length > 0)
  return { sections, archived: rows.filter((s) => s.archivedAt), count: live.length }
}

// "2–3 hours · From TTD 350": time, then price, as the client's list and the Book sheet read
export const serviceLine = (service) => `${formatDurationRange(service.shortestMinutes, service.durationMinutes)} · ${formatServicePrice(service)}`

// At most one marker: hidden first (it changes what clients see most), then the consultation level
export function serviceMarker(service) {
  if (service.active === false && !service.archivedAt) return { text: C.markHidden, hidden: true }
  if (service.consultation === 'required') return { text: C.markRequired }
  if (service.consultation === 'recommended') return { text: C.markRecommended }
  return null
}

// What the owner reads when a service write is refused (P2-E..G)
export function refusalText(error, { name, direction } = {}) {
  if (error?.code === 'VERSION_CONFLICT') return C.conflict
  const reason = error?.details?.reason
  if (reason === 'at_edge') return C.atEdge(direction)
  if (reason === 'only_consultation') return C.onlyConsultation
  if (error?.code === 'SERVICE_IN_USE') return C.inUse(name)
  return C.failed
}


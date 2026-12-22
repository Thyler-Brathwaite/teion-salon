// Pricing part 1: how the booking list shows Teion's services. The server still decides who may
// book what (CONSULTATION_REQUIRED); this only explains it early.
import { GROUPS } from '../../content/serviceGroups.js'

export const OTHER_GROUP = { key: 'other', name: 'Other services' }

// 'consult': Teion books it after a consultation (P1-P); 'open': clients book it here
export const accessOf = (service) => (service?.consultation === 'required' ? 'consult' : 'open')

const lowest = (services) => {
  const prices = services.filter((s) => typeof s.priceCents === 'number').map((s) => s.priceCents)
  return prices.length ? Math.min(...prices) : null
}

// [{ key, name, services, from, consultOnly }] in GROUPS order, empty groups dropped, services with
// no group last as "Other services", the consultation left out (it has its own rows).
export function groupServices(list) {
  const services = (list ?? []).filter((s) => s.kind !== 'consultation')
  const known = new Set(GROUPS.map((g) => g.key))
  const out = GROUPS.map((g) => ({ key: g.key, name: g.name, services: services.filter((s) => s.group === g.key) }))
  out.push({ ...OTHER_GROUP, services: services.filter((s) => !known.has(s.group)) })
  return out
    .filter((g) => g.services.length > 0)
    .map((g) => ({ ...g, from: lowest(g.services), consultOnly: g.services.every((s) => accessOf(s) === 'consult') }))
}

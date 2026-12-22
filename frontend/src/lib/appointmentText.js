// Pricing part 1: how an appointment names its services, price, "For" and "Your hair". Older
// appointments have one service, a fixed price and neither line (Review Focus 4).
import { groupByKey } from '../content/serviceGroups.js'
import { formatServicePrice, formatTotal } from './price.js'

export const servicesOf = (a) => (a.services?.length ? a.services : [a.service])
export const servicesName = (a) => servicesOf(a).map((s) => s.name).join(' + ')
export const isCombined = (a) => servicesOf(a).length > 1

// The length the appointment holds: Teion may have set it (P1-I). The owner's shape says it
// (lengthMinutes); the client's has the start and end; older rows hold their one service.
export function heldMinutes(a) {
  if (a.lengthMinutes) return a.lengthMinutes
  if (a.startAt && a.endAt) return Math.round((Date.parse(a.endAt) - Date.parse(a.startAt)) / 60_000)
  return a.service.durationMinutes
}

export const appointmentPrice = (a) => (isCombined(a) ? formatTotal(servicesOf(a)) : formatServicePrice(a.service))

const ONE_VISIT = { yes: ', in one visit', separate: ', in separate visits', not_sure: ', not sure about one visit' }

// "Hair extensions + Colour, in one visit"; "Not sure yet" when no group was ticked
export function forText(consultFor) {
  if (!consultFor) return null
  const groups = consultFor.groups ?? []
  if (groups.length === 0) return 'Not sure yet'
  return `${groups.map((g) => groupByKey(g)?.name ?? g).join(' + ')}${ONE_VISIT[consultFor.oneVisit] ?? ''}`
}

// "4 bundles"; "Long length, thick, 4 bundles"
export function hairText(hair) {
  if (!hair) return null
  const parts = []
  if (hair.length) parts.push(`${hair.length} length`)
  if (hair.thickness) parts.push(hair.thickness === 'not_sure' ? 'thickness not sure' : hair.thickness)
  if (hair.bundles) parts.push(hair.bundles >= 6 ? '6 or more bundles' : `${hair.bundles} bundles`)
  if (parts.length === 0) return null
  const text = parts.join(', ')
  return text[0].toUpperCase() + text.slice(1)
}

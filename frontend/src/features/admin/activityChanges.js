// Activity's Details (F7C1-K; small fixes 2026-12-07, FE-ADM-63): "Status: confirmed → cancelled" for simple values,
// the changed names for the rest. Booking settings and services read in their forms' own words; a key with no
// entry here shows as itself, so a field added later is never hidden.
import { groupByKey } from '../../content/serviceGroups.js'
import { formatPrice } from '../../lib/price.js'
import { formatDayShort, formatDuration } from '../../lib/salonTime.js'
import { ACTIVITY_COPY as C } from './activityCopy.js'
import { dayAndTime } from './adminTime.js'
import { SETTINGS_COPY as S } from './scheduleCopy.js'
import { SERVICES_COPY as SV } from './servicesCopy.js'

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/

const minutes = (m) => (m === 0 ? S.none : formatDuration(m))
const hours = (h) => minutes(h * 60)
const onOff = (v) => (v ? C.on : C.off)
const yesNo = (v) => (v ? C.yes : C.no)

// { label, value?, empty?, single? } per field: value turns one side of a change into words, empty is what a null
// side means (else "—"), single shows only the new side (a value added, never changed)
const SETTINGS = {
  ...Object.fromEntries(Object.entries(S.label).map(([key, label]) => [key, { label }])),
  minNoticeMinutes: { label: S.label.minNoticeMinutes, value: minutes },
  startIncrementMinutes: { label: S.label.startIncrementMinutes, value: (m) => S.step[m] ?? minutes(m) },
  defaultBufferMinutes: { label: S.label.defaultBufferMinutes, value: minutes },
  ownerHoldMinutes: { label: S.label.ownerHoldMinutes, value: minutes },
  standbyRemoveBeforeHours: { label: S.label.standbyRemoveBeforeHours, value: hours },
  afterBookingHours: { label: S.label.afterBookingHours, value: hours },
  beforeAppointmentHours: { label: S.label.beforeAppointmentHours, value: hours },
  horizonMonths: { label: S.label.horizonMonths, value: S.months },
  remindersEnabled: { label: S.reminders, value: onOff },
  // Today › Needs you's Keep open (public holidays, OD-36): the day, added to the list
  holidaysKeptOpen: { label: C.holidayKeptOpen, value: formatDayShort, single: true },
}

const SERVICE = {
  name: { label: SV.name },
  description: { label: C.serviceFields.description },
  durationMinutes: { label: SV.held, value: minutes },
  shortestMinutes: { label: SV.shortest, value: minutes, empty: SV.sameAsHeld },
  bufferAfterMinutes: { label: SV.gap, value: minutes },
  priceCents: { label: SV.price, value: formatPrice },
  priceType: { label: C.serviceFields.priceType, value: (v) => SV.priceTypes[v] ?? v },
  consultation: { label: SV.booking, value: (v) => SV.levels[v] ?? v },
  group: { label: SV.group, value: (v) => groupByKey(v)?.name ?? v },
  kind: { label: C.serviceFields.kind, value: (v) => C.kinds[v] ?? v },
  active: { label: C.serviceFields.active, value: yesNo },
  displayOrder: { label: C.serviceFields.displayOrder },
  questions: { label: SV.questions },
  extrasNote: { label: C.serviceFields.extrasNote },
  archivedAt: { label: C.serviceFields.archivedAt },
  // A deleted service's web address: a code, and its name is already there (final review)
  slug: { hidden: true },
}

// The link for regulars (01 §3.58); when it stops is under C.fields
const REGULARS_LINK = { on: { label: C.on, value: yesNo } }

const FIELDS = { settings: SETTINGS, service: SERVICE, regulars_link: REGULARS_LINK }

export function changeLines(changes, { entityType, tz }) {
  const words = FIELDS[entityType] ?? {}
  const fieldOf = (key) => words[key] ?? { label: C.fields[key] ?? key }
  const show = (field, v) => (v == null ? (field.empty ?? '—') : typeof v === 'string' && ISO.test(v) ? dayAndTime(v, tz) : field.value ? field.value(v) : String(v))
  const simple = (value) => Array.isArray(value) && value.length === 2 && value.every((v) => v == null || typeof v !== 'object')
  const lines = []
  const add = (key, value) => {
    const field = fieldOf(key)
    if (field.hidden) return
    // Nothing on either side (a created consultation's group and price): nothing to say
    if (simple(value) && value[0] == null && value[1] == null) return
    if (simple(value) && field.single) lines.push(`${field.label}: ${show(field, value[1])}`)
    else if (simple(value)) lines.push(`${field.label}: ${show(field, value[0])} → ${show(field, value[1])}`)
    else lines.push(C.changedFields([field.label]))
  }
  for (const [key, value] of Object.entries(changes ?? {})) {
    if (key === 'fields' && Array.isArray(value)) lines.push(C.changedFields(value))
    else if (entityType === 'settings' && key === 'cancellationPolicy' && Array.isArray(value)) {
      // One line per changed part; lateBehavior is always "block" and never shown
      const [before, after] = value
      for (const part of ['afterBookingHours', 'beforeAppointmentHours']) {
        if (before?.[part] !== after?.[part]) add(part, [before?.[part] ?? null, after?.[part] ?? null])
      }
    } else add(key, value)
  }
  return lines
}

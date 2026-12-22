// Pricing part 2 (P2-J): the service form's values, and the server's body. Amounts are whole dollars in the
// form and cents on the server; "Same as time held" is an empty shortest time (null on the server).
import { formatDuration } from '../../lib/salonTime.js'
import { SERVICES_COPY as C } from './servicesCopy.js'

const GRID = 15
const MAX_HELD = 480
const MAX_GAP = 120
const MAX_AMOUNT = 100_000
const steps = (from, to) => Array.from({ length: Math.floor((to - from) / GRID) + 1 }, (_, i) => from + i * GRID)
// A stored value off the list (the consultation's 20 minutes) stays selectable, in its place
const withCurrent = (values, current) => (typeof current === 'number' && !values.includes(current) ? [...values, current].sort((a, b) => a - b) : values)

export const heldOptions = (current) => withCurrent(steps(GRID, MAX_HELD), current).map((value) => ({ value, label: formatDuration(value) }))
export const shortestOptions = (held, current) => [
  { value: '', label: C.sameAsHeld },
  ...withCurrent(steps(GRID, held), current === '' || current > held ? null : current).map((value) => ({ value, label: formatDuration(value) })),
]
export const gapOptions = (current) => withCurrent(steps(0, MAX_GAP), current).map((value) => ({ value, label: value === 0 ? 'No gap' : formatDuration(value) }))

export function toForm(service) {
  if (!service) {
    return { kind: 'service', name: '', group: '', description: '', priceType: 'from', amount: '', held: 60, shortest: '', gap: 15, consultation: 'none', questions: [], extrasNote: '', active: true }
  }
  return {
    kind: service.kind ?? 'service',
    name: service.name ?? '',
    group: service.group ?? '',
    description: service.description ?? '',
    priceType: service.priceType ?? 'fixed',
    amount: typeof service.priceCents === 'number' ? String(service.priceCents / 100) : '',
    held: service.durationMinutes,
    shortest: service.shortestMinutes ?? '',
    gap: service.bufferAfterMinutes ?? 15,
    consultation: service.consultation ?? 'none',
    questions: service.questions ?? [],
    extrasNote: service.extrasNote ?? '',
    active: service.active !== false,
  }
}

export function toBody(form) {
  const body = {
    name: form.name.trim(),
    description: form.description.trim(),
    priceType: form.priceType,
    priceCents: form.priceType === 'consultation' || form.amount.trim() === '' ? null : Math.round(Number(form.amount) * 100),
    durationMinutes: form.held,
    shortestMinutes: form.shortest === '' ? null : form.shortest,
    bufferAfterMinutes: form.gap,
    extrasNote: form.extrasNote.trim(),
    active: form.active,
  }
  if (form.kind === 'consultation') return body
  // The questions keep the server's order, whatever order they were ticked in
  return { ...body, group: form.group || null, consultation: form.consultation, questions: ['length', 'thickness', 'bundles'].filter((q) => form.questions.includes(q)) }
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// An edit sends only the fields that changed (so an untouched off-grid value is never re-checked)
export function changedFields(before, after) {
  const was = toBody(before)
  const now = toBody(after)
  return Object.fromEntries(Object.entries(now).filter(([key, value]) => !same(was[key], value)))
}

// The form's own checks, keyed by the server's field names (P2-J); the server checks again
export function formErrors(form) {
  const errors = {}
  if (!form.name.trim()) errors.name = C.errors.name
  if (form.kind !== 'consultation' && !form.group) errors.group = C.errors.group
  const amount = form.amount.trim()
  if (form.priceType !== 'consultation') {
    if (amount === '') {
      if (form.priceType === 'from') errors.priceCents = C.errors.priceCents
    } else if (!/^\d+$/.test(amount) || Number(amount) > MAX_AMOUNT) {
      errors.priceCents = C.errors.amountRange
    }
  }
  if (form.shortest !== '' && form.shortest > form.held) errors.shortestMinutes = C.errors.shortestMinutes
  if (form.extrasNote.trim().length > 120) errors.extrasNote = C.errors.extrasNote
  return errors
}

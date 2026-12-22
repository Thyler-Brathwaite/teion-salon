// The booking selection lives in the URL (10 §3, F4-C): /book?service=…&date=…&time=<startAt>&step=check.
// Anything invalid is dropped, so a hand-edited or old link opens the right step (Review Focus 1).
import { GROUP_KEYS } from '../../content/serviceGroups.js'
import { isRealDate, salonDateOf } from '../../lib/salonTime.js'

// The API's instants always carry Z or an offset; a time without one would be read in the device's zone
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/

export function parseSelection(params, { today, lastDay, timezone }) {
  const serviceId = params.get('service') || null
  const rawDate = params.get('date')
  const date = serviceId && isRealDate(rawDate) && rawDate >= today && rawDate <= lastDay ? rawDate : null
  const rawTime = params.get('time')
  const time =
    date && INSTANT.test(rawTime ?? '') && !Number.isNaN(Date.parse(rawTime)) && salonDateOf(rawTime, timezone) === date
      ? rawTime
      : null
  // The open group of the list (pricing part 1, P1-K); only without a service
  const rawGroup = params.get('group')
  const group = !serviceId && (GROUP_KEYS.includes(rawGroup) || rawGroup === 'other') ? rawGroup : null
  // Where a consultation was started from (P1-K); BookingFlow uses them only on a consultation
  const about = serviceId && GROUP_KEYS.includes(params.get('about')) ? params.get('about') : null
  const forId = about ? params.get('for') || null : null
  const multi = Boolean(serviceId) && params.get('multi') === '1'
  return { serviceId, date, time, check: Boolean(time) && params.get('step') === 'check', group, about, forId, multi }
}

// Phones: one step per screen. From 768 px the day, the times and the summary card share one screen (F4-B).
export function stepFor(sel, wide) {
  if (!sel.serviceId) return 'service'
  if (wide || !sel.date) return 'day'
  return sel.check ? 'check' : 'time'
}

// The URL of a step, keeping what that step needs (F4-C).
export function stepUrl(sel, step) {
  if (step === 'service') return '/book'
  const p = new URLSearchParams({ service: sel.serviceId })
  // A consultation's start is kept through day, time and Check (P1-K)
  if (sel.about) p.set('about', sel.about)
  if (sel.about && sel.forId) p.set('for', sel.forId)
  if (sel.multi) p.set('multi', '1')
  // On a phone a date in the URL means the Time step, so the Day step's URL has none (Task 4 ruling)
  if (step !== 'day' && sel.date) p.set('date', sel.date)
  if ((step === 'time' || step === 'check') && sel.time) p.set('time', sel.time)
  if (step === 'check') p.set('step', 'check')
  return `/book?${p}`
}

// A consultation, started from a group (about), a service (for) or "More than one service" (multi=1)
export function consultUrl(consultationId, { about = null, forId = null, multi = false } = {}) {
  const p = new URLSearchParams({ service: consultationId })
  if (about) p.set('about', about)
  if (forId) p.set('for', forId)
  if (multi) p.set('multi', '1')
  return `/book?${p}`
}

// Standby links carry the service (and day) so F5 can prefill its form (F4-N).
export const standbyUrl = (serviceId, date) =>
  `/account/standby?${new URLSearchParams(date ? { service: serviceId, date } : { service: serviceId })}`

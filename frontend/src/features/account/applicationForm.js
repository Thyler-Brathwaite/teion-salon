// Client checks for the application and profile forms (F3-B). A convenience only: the server decides (10 §10).
import { normalisePhone } from '../../lib/phone.js'
import { SITE } from '../../seo/site.js'

export const APPLY_TITLE = 'Tell us about you'
export const APPLY_LEDE = 'New clients are approved by Teion before their first booking. It only takes a minute.'
export const NAME_MAX = 50
export const NOTES_MAX = 500
export const SUMMARY_TITLE = 'Please check the highlighted fields.'

export const MESSAGES = {
  firstName: 'Enter your first name',
  lastName: 'Enter your last name',
  phoneEmpty: 'Enter your phone number',
  phoneInvalid: 'Enter a phone number like 868-752-3174',
  consent: 'Tick the box to agree, so Teion can contact you about appointments',
  tooLong: `Use ${NAME_MAX} characters or fewer`,
}

// Our words for a field the server refused, when the value itself doesn't say why.
const SERVER_FALLBACK = {
  firstName: MESSAGES.firstName,
  lastName: MESSAGES.lastName,
  phone: MESSAGES.phoneInvalid,
  consent: MESSAGES.consent,
}

function checkName(value, empty) {
  const v = value.trim()
  if (!v) return empty
  if (v.length > NAME_MAX) return MESSAGES.tooLong
  return null
}

function checkPhone(value) {
  if (!value.trim()) return MESSAGES.phoneEmpty
  return normalisePhone(value) ? null : MESSAGES.phoneInvalid
}

// { field: message } for what is wrong with the values; `consent` is checked only when present in values.
export function checkApplication(values) {
  const out = {}
  const first = checkName(values.firstName, MESSAGES.firstName)
  const last = checkName(values.lastName, MESSAGES.lastName)
  const phone = checkPhone(values.phone)
  if (first) out.firstName = first
  if (last) out.lastName = last
  if (phone) out.phone = phone
  if ('consent' in values && !values.consent) out.consent = MESSAGES.consent
  return out
}

const capitalise = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s)

// The server's field errors in our words: our check of the value first, then our fallback, then the server's text.
export function serverFieldMessages(serverFields, values) {
  const ours = checkApplication(values)
  const out = {}
  for (const [field, message] of Object.entries(serverFields)) {
    out[field] = ours[field] ?? SERVER_FALLBACK[field] ?? capitalise(message)
  }
  return out
}

// Retry-After can be about a day for the application (3 a day): speak in hours past 90 s (Review Focus 3).
export function retryMessage(seconds) {
  if (seconds <= 90) return `Too many tries. Please wait ${seconds} seconds.`
  const hours = Math.ceil(seconds / 3600)
  return `You've sent this form too many times today. Please try again in about ${hours} ${hours === 1 ? 'hour' : 'hours'}, or call ${SITE.phoneDisplay}.`
}

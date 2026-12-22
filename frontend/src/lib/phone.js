// The same rules, in the same order, as the server's Phone (backend/src/routes/schemas.js).
// The server stays the authority; this only spares a round trip for an obvious typo.
export function normalisePhone(raw) {
  const compact = String(raw ?? '').replace(/[\s\-().]/g, '')
  if (/^\d{7}$/.test(compact)) return `+1868${compact}`
  if (/^868\d{7}$/.test(compact)) return `+1${compact}`
  if (/^1868\d{7}$/.test(compact)) return `+${compact}`
  if (/^\+\d{8,15}$/.test(compact)) return compact
  return null
}

// +18687523174 -> 868-752-3174; any other number as it is.
export function formatPhone(e164) {
  const m = /^\+1(868)(\d{3})(\d{4})$/.exec(e164 ?? '')
  return m ? `${m[1]}-${m[2]}-${m[3]}` : e164
}

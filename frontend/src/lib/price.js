// The server's price in TTD cents: 0 is free, null means ask the salon (F4-Q). Thousands are
// grouped, "TTD 1,500" (P1-E). The only place prices are formatted (pricing part 1).
export function formatPrice(cents) {
  if (cents === 0) return 'Free'
  if (cents == null) return 'Price on request'
  const ttd = cents / 100
  const digits = Number.isInteger(ttd) ? 0 : 2
  return `TTD ${ttd.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
}

// A service (or an appointment's snapshot) by its price type; older rows have none and are fixed
export function formatServicePrice(service) {
  if (service?.priceType === 'consultation') return 'Price at consultation'
  if (service?.priceType === 'from') return `From ${formatPrice(service.priceCents)}`
  return formatPrice(service?.priceCents)
}

// Several services as one (Teion's booking, P1-J): "From TTD 1,120", with
// " · + price at consultation" when one is priced there
export function formatTotal(services) {
  const atConsultation = services.some((s) => s.priceType === 'consultation')
  const priced = services.filter((s) => s.priceType !== 'consultation' && typeof s.priceCents === 'number')
  if (priced.length === 0) return atConsultation ? 'Price at consultation' : formatPrice(null)
  const total = priced.reduce((sum, s) => sum + s.priceCents, 0)
  const from = priced.some((s) => s.priceType === 'from') || atConsultation ? 'From ' : ''
  return `${from}${formatPrice(total)}${atConsultation ? ' · + price at consultation' : ''}`
}

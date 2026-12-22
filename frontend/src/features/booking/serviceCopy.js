// Pricing part 1: the words of the consultation screens (12-website-copy, round 3). Prices are the
// server's, formatted only in lib/price.js.
import { groupByKey } from '../../content/serviceGroups.js'
import { formatServicePrice } from '../../lib/price.js'
import { groupServices } from './serviceAccess.js'

export const CONSULT_COPY = {
  tileLine: (duration) => `${duration} · paid at the salon`,
  noConsultation: 'Please call {phone} to book this.',
}

const noPeriod = (text) => (text ?? '').replace(/\.$/, '')

// "From TTD 520 at the salon, from TTD 1,800 at your home." from the weddings services' own names
function weddingPrices(services) {
  const parts = services.map((s, i) => {
    const where = s.name.replace(/^Wedding styling\s*/i, '')
    const price = formatServicePrice(s)
    return `${i === 0 ? price : price.charAt(0).toLowerCase() + price.slice(1)} ${where}`.trim()
  })
  return parts.length ? ` ${parts.join(', ')}.` : ''
}

// The screen for a group Teion books after a consultation (Colour, Weddings), or for one such
// service in another group. `forId` is the service the client came from, if any.
export function consultScreen({ list, groupKey = null, service = null }) {
  const groups = groupServices(list)
  const key = groupKey ?? service?.group ?? null
  const group = groups.find((g) => g.key === key) ?? null
  const info = groupByKey(key)
  const asGroup = Boolean(group?.consultOnly && info)
  if (asGroup && key === 'weddings') {
    return {
      about: key,
      title: info.name,
      line: noPeriod(info.line),
      lead: 'Weddings start with a consultation.',
      body: `Teion plans the day with you, gives you the price and books it.${weddingPrices(group.services)}`,
      button: 'Book a wedding consultation',
      backTo: '/book',
    }
  }
  if (asGroup) {
    const lower = info.name.toLowerCase()
    return {
      about: key,
      title: info.name,
      line: noPeriod(info.line),
      lead: `${info.name} starts with a consultation.`,
      body: `Teion looks at your hair, you choose together, and he gives you the price. Then he books your ${lower} appointment with you.`,
      button: `Book a ${lower} consultation`,
      backTo: '/book',
    }
  }
  return {
    about: key,
    title: service.name,
    line: noPeriod(service.description),
    lead: 'This starts with a consultation.',
    body: `Teion checks your hair and gives you the price. Then he books your ${service.name.toLowerCase()} with you.`,
    button: 'Book a consultation',
    backTo: key ? `/book?group=${encodeURIComponent(key)}` : '/book',
  }
}

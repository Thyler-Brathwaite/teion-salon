import { Link } from 'react-router-dom'
import { SITE } from '../seo/site.js'
import '../css/Services.css'
import ServiceCard from './ServiceCard.jsx'
import { GROUPS } from '../content/serviceGroups.js'
import { useServices } from '../api/endpoints/services.js'
import { groupServices } from '../features/booking/serviceAccess.js'
import { formatPrice } from '../lib/price.js'

const PHONE = <a href={SITE.phoneHref}>{SITE.phoneDisplay}</a>

// Pricing part 1 (01 §3.35, §3.41): one card per group, in today's shape. A group whose every
// service starts with a consultation says so instead of a price. Services with no group (an old
// list) make no card.
export default function Services() {
  const { data, isPending, isError } = useServices({ kind: 'service' })
  const groups = groupServices(data?.data ?? []).filter((g) => g.key !== 'other')

  let body
  if (isPending) {
    body = (
      <div className="services-grid" aria-busy="true">
        {GROUPS.map((g) => (
          <div key={g.key} className="service-skeleton" aria-hidden="true" />
        ))}
      </div>
    )
  } else if (isError) {
    body = (
      <p className="services-note" role="status">
        We couldn't load the services. Call {PHONE} to book.
      </p>
    )
  } else if (groups.length === 0) {
    body = <p className="services-note">Call to book: {PHONE}.</p>
  } else {
    body = (
      <>
        <div className="services-grid">
          {groups.map((g, i) => {
            const info = GROUPS.find((x) => x.key === g.key)
            return (
              <ServiceCard
                key={g.key}
                index={i}
                group={info}
                priceLine={g.consultOnly || g.from == null ? 'Starts with a consultation' : `From ${formatPrice(g.from)}`}
              />
            )
          })}
        </div>
        <p className="services-price-note">Prices can go up on the day, depending on your hair. You pay at the salon.</p>
      </>
    )
  }

  return (
    <section id="services" data-field="black" className="services">
      <div className="services-inner">
        <h2 className="cond services-title gold-polish">Our Featured Services</h2>
        {body}
        <div className="services-cta">
          <p className="services-cta-text">Not sure what you need?</p>
          <Link className="btn btn-outline" to="/consultation">Book a consultation</Link>
        </div>
      </div>
    </section>
  )
}

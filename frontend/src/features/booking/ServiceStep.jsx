import { Link, useNavigate } from 'react-router-dom'
import { messageFor } from '../../api/errors.js'
import { formatPrice, formatServicePrice } from '../../lib/price.js'
import { formatDurationRange } from '../../lib/salonTime.js'
import GroupList from '../../ui/GroupList.jsx'
import InlineError from '../../ui/InlineError.jsx'
import WithPhone from '../eligibility/WithPhone.jsx'
import { COPY } from './bookingCopy.js'
import { consultUrl } from './selection.js'
import { accessOf, groupServices } from './serviceAccess.js'

// One short row: name and price, the time under it. A service Teion books after a consultation
// leads to its consultation screen instead (P1-P). Every visible word is in the name (WCAG 2.5.3).
function ServiceRow({ service }) {
  const consult = accessOf(service) === 'consult'
  const price = consult ? null : formatServicePrice(service)
  const line = consult ? COPY.startsWithConsultation : formatDurationRange(service.shortestMinutes, service.durationMinutes)
  // DOM order is the order heard (name, time, price); CSS puts the price at the end of the first line
  return (
    <li>
      <Link
        className="service-row"
        to={`/book?service=${encodeURIComponent(service.id)}`}
        aria-label={[service.name, line, price].filter(Boolean).join(', ')}
      >
        <span className="service-name">{service.name}</span> <span className="service-duration">{line}</span>{' '}
        {price ? <span className="service-price">{price}</span> : <span className="service-price group-mark-inline" data-mark="›" aria-hidden="true" />}
      </Link>
    </li>
  )
}

// Step 1 (pricing part 1, round 3): seven one-line groups, then "More than one service" and
// "Not sure what you need", then the foot line (P1-Q). The open group lives in the URL (?group=).
export default function ServiceStep({ services, notice, group = null }) {
  const navigate = useNavigate()
  const list = services.data?.data
  const groups = list ? groupServices(list) : []
  const consultation = list?.find((s) => s.kind === 'consultation') ?? null
  // A single group (an old list) is shown open
  const open = group ?? (groups.length === 1 ? groups[0].key : null)

  const items = groups.map((g) => ({
    key: g.key,
    title: g.name,
    meta: g.consultOnly ? COPY.consultationFirst : COPY.from(formatPrice(g.from)),
    href: g.consultOnly ? `/book?group=${g.key}` : undefined,
    content: (
      <>
        <ul className="service-list">
          {g.services.map((s) => (
            <ServiceRow key={s.id} service={s} />
          ))}
        </ul>
        {consultation ? (
          <Link className="consult-box" to={consultUrl(consultation.id, { about: g.key === 'other' ? null : g.key })}>
            <b>{COPY.notSureWhich}</b> {COPY.bookConsultation(formatServicePrice(consultation))}
            <span className="group-mark-inline" data-mark=" ›" aria-hidden="true" />
          </Link>
        ) : null}
      </>
    ),
  }))

  return (
    <>
      {notice ? (
        <p className="app-notice" role="status">
          {notice}
        </p>
      ) : null}
      {services.isPending ? (
        <div className="group-list" aria-hidden="true">
          {Array.from({ length: 7 }, (_, i) => (
            <span key={i} className="group-row service-row-skeleton" />
          ))}
        </div>
      ) : null}
      {services.isError && !list ? (
        <InlineError
          message={messageFor(services.error)}
          requestId={services.error?.requestId}
          onRetry={() => services.refetch()}
          busy={services.isFetching}
        />
      ) : null}
      {list && groups.length === 0 && !consultation ? (
        <p className="app-body">
          <WithPhone text={COPY.noServices} />
        </p>
      ) : null}
      {groups.length > 0 ? (
        <GroupList
          items={items}
          expandedKey={open}
          focusKey={group}
          // Replace, so Back leaves the list instead of walking through every group opened
          onExpandedChange={(key) => navigate(key ? `/book?group=${encodeURIComponent(key)}` : '/book', { replace: true })}
          LinkComponent={Link}
        />
      ) : null}
      {consultation ? (
        <div className="group-list help-rows">
          <Link className="group-row group-row-two" to={consultUrl(consultation.id, { multi: true })}>
            <span className="group-name">{COPY.multi}</span>{' '}
            <span className="group-meta">{COPY.multiLine}</span>
            <span className="group-mark" data-mark="›" aria-hidden="true" />
          </Link>
          {/* Named by their words (no label: axe compares a label's punctuation with the text) */}
          <Link className="group-row group-row-two" to={consultUrl(consultation.id)}>
            <span className="group-name">{COPY.notSure}</span>{' '}
            <span className="group-meta">{COPY.notSureLine(consultation.durationMinutes, formatServicePrice(consultation))}</span>
            <span className="group-mark" data-mark="›" aria-hidden="true" />
          </Link>
        </div>
      ) : null}
      {list && list.length > 0 ? <p className="app-body booking-footnote">{COPY.priceFoot}</p> : null}
    </>
  )
}

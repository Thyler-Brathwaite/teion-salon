import { Link, useSearchParams } from 'react-router-dom'
import { useMyAppointments } from '../../api/endpoints/appointments.js'
import { useMe } from '../../api/endpoints/me.js'
import { messageFor } from '../../api/errors.js'
import { formatDayShort, isRealDate } from '../../lib/salonTime.js'
import InlineError from '../../ui/InlineError.jsx'
import AccountScreen from './AccountScreen.jsx'
import AppointmentRow from './AppointmentRow.jsx'
import PastFilter from './PastFilter.jsx'
import { COPY } from './accountCopy.js'
import '../../css/account/Account.css'

// The server's refusals of the query (from, to) as { field: message }
function queryFieldErrors(error) {
  if (error?.code !== 'VALIDATION_FAILED') return {}
  const out = {}
  for (const f of error.details?.fields ?? []) if (f.location === 'query' && f.path && !(f.path in out)) out[f.path] = f.message
  return out
}

function emptyText(scope, from, to) {
  if (scope === 'upcoming') return COPY.emptyUpcoming
  if (from && to) return COPY.emptyBetween(formatDayShort(from), formatDayShort(to))
  if (from) return COPY.emptyFrom(formatDayShort(from))
  if (to) return COPY.emptyTo(formatDayShort(to))
  return COPY.emptyPast
}

// My appointments (09 §10.1, mockup #appts): the tab and the dates live in the URL (F5-A, F5-F);
// anything invalid there is ignored.
export default function AppointmentsPage() {
  const [params, setParams] = useSearchParams()
  const scope = params.get('tab') === 'past' ? 'past' : 'upcoming'
  const from = scope === 'past' && isRealDate(params.get('from')) ? params.get('from') : null
  const to = scope === 'past' && isRealDate(params.get('to')) ? params.get('to') : null
  const me = useMe()
  const list = useMyAppointments({ scope, from, to })
  const eligibility = me.data?.eligibility

  const seen = new Set()
  const rows = (list.data?.pages ?? [])
    .flatMap((p) => p.data)
    .filter((a) => {
      if (seen.has(a.id)) return false
      seen.add(a.id)
      return true
    })
  const fieldErrors = queryFieldErrors(list.error)
  const hasFieldErrors = Object.keys(fieldErrors).length > 0

  const applyDates = (dates) => {
    const next = new URLSearchParams({ tab: 'past' })
    if (dates.from) next.set('from', dates.from)
    if (dates.to) next.set('to', dates.to)
    setParams(next)
  }

  return (
    <AccountScreen title={COPY.appointmentsTitle}>
      <nav className="appt-tabs" aria-label={COPY.tabsLabel}>
        <Link className="appt-tab" to="/account/appointments" aria-current={scope === 'upcoming' ? 'page' : undefined}>
          {COPY.upcomingTab(eligibility?.upcomingCount)}
        </Link>
        <Link className="appt-tab" to="/account/appointments?tab=past" aria-current={scope === 'past' ? 'page' : undefined}>
          {COPY.pastTab}
        </Link>
      </nav>

      {scope === 'past' ? (
        <PastFilter key={`${from}|${to}`} from={from} to={to} serverErrors={fieldErrors} onApply={applyDates} />
      ) : null}

      <p className="appt-count" aria-live="polite">
        {rows.length ? COPY.count(rows.length) : ''}
      </p>

      {list.isPending ? (
        <p className="app-body" aria-busy="true">
          {COPY.loading}
        </p>
      ) : null}
      {list.isError && !hasFieldErrors && rows.length === 0 ? (
        <InlineError message={messageFor(list.error)} requestId={list.error?.requestId} onRetry={() => list.refetch()} busy={list.isFetching} />
      ) : null}

      {list.isSuccess && rows.length === 0 ? (
        <div className="appt-empty">
          <p className="app-body">{emptyText(scope, from, to)}</p>
          {scope === 'upcoming' ? (
            <Link className="app-button" to="/book">
              {COPY.emptyUpcomingAction}
            </Link>
          ) : null}
        </div>
      ) : null}

      {rows.length ? (
        <ul className="appt-list">
          {rows.map((a, i) => (
            <AppointmentRow key={a.id} appointment={a} index={i} />
          ))}
        </ul>
      ) : null}

      {list.hasNextPage ? (
        <button
          type="button"
          className="app-button app-button-outline appt-more"
          disabled={list.isFetchingNextPage}
          onClick={() => {
            if (!list.isFetchingNextPage) list.fetchNextPage()
          }}
        >
          {COPY.showMore}
        </button>
      ) : null}
      {list.isFetchNextPageError ? <InlineError message={messageFor(list.error)} requestId={list.error?.requestId} /> : null}

      {scope === 'upcoming' && eligibility && rows.length > 0 ? (
        <div className="appt-foot">
          <span className="app-meta">{COPY.used(eligibility.upcomingCount, eligibility.maxUpcoming)}</span>
          {eligibility.canBook ? (
            <Link className="app-button" to="/book">
              {COPY.bookAnother}
            </Link>
          ) : null}
        </div>
      ) : null}
    </AccountScreen>
  )
}

import { useId, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuditPages } from '../../api/endpoints/admin.js'
import { messageFor } from '../../api/errors.js'
import PageTitle from '../../layout/PageTitle.jsx'
import { formatDayShort, isRealDate, salonDateOf } from '../../lib/salonTime.js'
import { changeLines } from './activityChanges.js'
import { ACTIVITY_COPY as C } from './activityCopy.js'
import { TZ_FALLBACK, clock, dayAndTime, shortName } from './adminTime.js'
import { salonTodayOf, spanOf } from './scheduleTime.js'
import '../../css/admin/Activity.css'

// Who or what a row is about, in words, and where it links (F7C1-J/K). Closures and windows carry no subject:
// their days come from the changes.
function subjectOf(row, tz) {
  const s = row.subject
  const after = (key) => {
    const v = row.changes?.[key]
    return Array.isArray(v) ? (v[1] ?? v[0]) : null
  }
  switch (row.entityType) {
    case 'appointment':
      return s ? { text: [shortName(s.client), s.startAt && dayAndTime(s.startAt, tz), s.serviceName].filter(Boolean).join(' · '), to: `/admin/appointments/${row.entityId}` } : null
    case 'client':
      return s?.client ? { text: shortName(s.client), to: `/admin/clients/${row.entityId}` } : null
    case 'standby':
      return s ? { text: [shortName(s.client), s.serviceName, s.preferredDate && formatDayShort(s.preferredDate)].filter(Boolean).join(' · ') } : null
    case 'hold':
      return s ? { text: [s.startAt && dayAndTime(s.startAt, tz), s.serviceName].filter(Boolean).join(' · ') } : null
    case 'service':
      return s?.serviceName ? { text: s.serviceName } : null
    case 'closure': {
      const start = after('startAt')
      const end = after('endAt')
      if (!start || !end) return null
      const span = spanOf(start, end, tz, 'All day')
      return { text: [span.days, span.when].filter(Boolean).join(' · ') }
    }
    case 'new_client_window': {
      const start = after('opensAt')
      const end = after('closesAt')
      return start && end ? { text: spanOf(start, end, tz, null).days } : null
    }
    default:
      return null
  }
}

function Row({ row, tz }) {
  const [open, setOpen] = useState(false)
  const detailsId = useId()
  const subject = subjectOf(row, tz)
  const what = C.actions[row.action] ?? C.itemChanged(C.items[row.entityType] ?? C.items.settings)
  return (
    <li className="activity-row">
      <span className="activity-time adm-num">{clock(row.at, tz)}</span>
      <div className="activity-body">
        <p className="activity-what">{what}</p>
        {subject ? (
          <p className="activity-subject">{subject.to ? <Link to={subject.to}>{subject.text}</Link> : subject.text}</p>
        ) : null}
        <p className="adm-small adm-muted">{C.who[row.actor?.type] ?? C.someone}</p>
        {open ? (
          <div id={detailsId} className="activity-details">
            {changeLines(row.changes, { entityType: row.entityType, tz }).map((line) => (
              <p key={line}>{line}</p>
            ))}
            {row.requestId ? <p className="adm-muted">{C.request(row.requestId)}</p> : null}
          </div>
        ) : null}
      </div>
      <button type="button" className="adm-btn adm-btn--text activity-toggle" aria-expanded={open} aria-controls={detailsId} onClick={() => setOpen((o) => !o)}>
        {C.details}
      </button>
    </li>
  )
}

function Day({ date, rows, today, tz }) {
  const id = useId()
  return (
    <section className="adm-panel activity-day" aria-labelledby={id}>
      <h2 id={id} className="adm-panel-head adm-h2">
        {date === today ? C.today : formatDayShort(date)}
      </h2>
      <ul className="activity-list">
        {rows.map((r) => (
          <Row key={r.id} row={r} tz={tz} />
        ))}
      </ul>
    </section>
  )
}

// Activity (F7C1-K, FE-ADM-24, 40): the audit log in plain sentences, grouped by salon day, filtered by item and
// days in the address, 50 a page.
export default function ActivityPage() {
  const tz = TZ_FALLBACK
  const ids = { what: useId(), from: useId(), to: useId() }
  const [params, setParams] = useSearchParams()
  const type = C.types.includes(params.get('type')) ? params.get('type') : ''
  const from = isRealDate(params.get('from') ?? '') ? params.get('from') : ''
  const to = isRealDate(params.get('to') ?? '') ? params.get('to') : ''
  const pages = useAuditPages({ type, from, to })
  const rows = pages.data?.pages.flatMap((p) => p.data) ?? []
  const today = salonTodayOf(tz)

  const setParam = (key) => (e) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (e.target.value) next.set(key, e.target.value)
        else next.delete(key)
        return next
      },
      { replace: true },
    )

  const days = []
  for (const r of rows) {
    const date = salonDateOf(r.at, tz)
    if (days.at(-1)?.date !== date) days.push({ date, rows: [] })
    days.at(-1).rows.push(r)
  }

  return (
    <div className="adm-page activity">
      <header className="adm-head">
        <div>
          <PageTitle>{C.title}</PageTitle>
          <p className="adm-text adm-muted">{C.sub}</p>
        </div>
      </header>
      <div className="adm-panel adm-panel-body activity-filters">
        <div className="adm-field">
          <label className="adm-label" htmlFor={ids.what}>
            {C.what}
          </label>
          <select id={ids.what} className="adm-select" value={type} onChange={setParam('type')}>
            <option value="">{C.all}</option>
            {C.types.map((t) => (
              <option key={t} value={t}>
                {C.typeNames[t]}
              </option>
            ))}
          </select>
        </div>
        <div className="adm-field">
          <label className="adm-label" htmlFor={ids.from}>
            {C.from}
          </label>
          <input id={ids.from} className="adm-input" type="date" value={from} max={to || undefined} onChange={setParam('from')} />
        </div>
        <div className="adm-field">
          <label className="adm-label" htmlFor={ids.to}>
            {C.to}
          </label>
          <input id={ids.to} className="adm-input" type="date" value={to} min={from || undefined} onChange={setParam('to')} />
        </div>
      </div>
      {pages.isError ? (
        <p className="adm-error" role="alert">
          {messageFor(pages.error, 'admin')}
        </p>
      ) : null}
      {pages.data && !rows.length ? <p className="adm-text">{C.none}</p> : null}
      {days.map((d) => (
        <Day key={d.date} date={d.date} rows={d.rows} today={today} tz={tz} />
      ))}
      {pages.hasNextPage ? (
        <button type="button" className="adm-btn activity-more" disabled={pages.isFetchingNextPage} onClick={() => pages.fetchNextPage()}>
          {C.loadMore}
        </button>
      ) : null}
    </div>
  )
}

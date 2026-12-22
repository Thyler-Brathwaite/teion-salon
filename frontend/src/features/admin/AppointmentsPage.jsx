import { useEffect, useId, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { useAdminAppointments, useAdminServices } from '../../api/endpoints/admin.js'
import { messageFor } from '../../api/errors.js'
import PageTitle from '../../layout/PageTitle.jsx'
import { salonToday } from '../../lib/salonTime.js'
import { useMediaQuery } from '../../lib/useMediaQuery.js'
import { APPTS_COPY as C } from './adminCopy.js'
import { TZ_FALLBACK, clock, dayAndTime, fullName, presetRange } from './adminTime.js'
import '../../css/admin/Appointments.css'
import { servicesName } from '../../lib/appointmentText.js'

const PRESETS = ['all', 'today', 'week', 'next7', 'custom']
const SORTS = ['start_desc', 'start_asc', 'booked_desc']
const STATUSES = ['confirmed', 'completed', 'no_show', 'cancelled']

function useDebounced(value, ms) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setSettled(value), ms)
    return () => clearTimeout(id)
  }, [value, ms])
  return settled
}

const statusWord = (s) => C.statusWords[s] ?? s
const sourceWord = (s) => C.sourceWords[s] ?? ''

function TodaySection({ today, timezone }) {
  const id = useId()
  const location = useLocation()
  const list = useAdminAppointments({ from: today, to: today, sort: 'start_asc', limit: 100 })
  const rows = list.data?.data ?? []
  return (
    <section className="adm-panel" aria-labelledby={id}>
      <div className="adm-panel-head">
        <h2 id={id}>{C.today}</h2>
      </div>
      {list.data && rows.length === 0 ? <p className="adm-panel-body adm-muted">{C.noneToday}</p> : null}
      <ul className="appts-today">
        {rows.map((a) => (
          <li key={a.id}>
            <Link className="appts-today-link" to={`/admin/appointments/${a.id}`} state={{ background: location }}>
              <span className="adm-num appts-time">{clock(a.startAt, timezone)}</span>
              <span>{`${fullName(a.client)} · ${servicesName(a)}`}</span>
              {a.status !== 'confirmed' ? <span className="adm-pill">{statusWord(a.status)}</span> : null}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

// Appointments (F7A-K): a Today section above All appointments, whose filters live in the URL (sort, status,
// service, dates, search), paged by the server's cursor. A table from 1024 px, two-line rows below.
export default function AppointmentsPage() {
  const timezone = TZ_FALLBACK
  const wide = useMediaQuery('(min-width: 1024px)')
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const today = salonToday(new Date(), timezone).date
  const allId = useId()
  const services = useAdminServices()

  const when = PRESETS.includes(params.get('when')) ? params.get('when') : 'all'
  const sort = SORTS.includes(params.get('sort')) ? params.get('sort') : 'start_desc'
  const status = STATUSES.includes(params.get('status')) ? params.get('status') : ''
  const serviceId = params.get('serviceId') ?? ''
  const [text, setText] = useState(params.get('q') ?? '')
  const q = useDebounced(text.trim().slice(0, 50), 300)

  const setParam = (changes) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        for (const [k, v] of Object.entries(changes)) {
          if (v === '' || v == null) next.delete(k)
          else next.set(k, v)
        }
        return next
      },
      { replace: true },
    )

  useEffect(() => {
    if ((params.get('q') ?? '') !== q) setParam({ q })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the settled search writes the URL
  }, [q])

  const range = presetRange(when, today, { from: params.get('from'), to: params.get('to') })
  const list = useAdminAppointments({ ...range, status, serviceId, q: params.get('q') ?? '', sort }, { infinite: true })
  const rows = list.data?.pages.flatMap((p) => p.data) ?? []
  const allServices = [...(services.data?.data ?? [])].sort((a, b) => a.displayOrder - b.displayOrder)

  return (
    <div className="adm-page appts">
      <PageTitle>{C.title}</PageTitle>
      <TodaySection today={today} timezone={timezone} />

      <section className="adm-panel" aria-labelledby={allId}>
        <div className="adm-panel-head">
          <h2 id={allId}>{C.all}</h2>
        </div>
        <div className="adm-panel-body appts-filters">
          <div className="appts-presets" role="group" aria-label={C.dates}>
            {PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                className="adm-chip"
                aria-pressed={when === p}
                onClick={() => setParam({ when: p === 'all' ? '' : p, ...(p === 'custom' ? {} : { from: '', to: '' }) })}
              >
                {C.presets[p]}
              </button>
            ))}
          </div>
          {when === 'custom' ? (
            <div className="appts-custom">
              <label className="adm-field">
                <span className="adm-label">{C.from}</span>
                <input className="adm-input" type="date" value={params.get('from') ?? ''} onChange={(e) => setParam({ from: e.target.value })} />
              </label>
              <label className="adm-field">
                <span className="adm-label">{C.to}</span>
                <input className="adm-input" type="date" value={params.get('to') ?? ''} onChange={(e) => setParam({ to: e.target.value })} />
              </label>
            </div>
          ) : null}
          <div className="appts-selects">
            <label className="adm-field appts-search">
              <span className="adm-label">{C.search}</span>
              <input className="adm-input" type="search" placeholder={C.searchHint} value={text} onChange={(e) => setText(e.target.value)} />
            </label>
            <label className="adm-field">
              <span className="adm-label">{C.status}</span>
              <select className="adm-select" value={status} onChange={(e) => setParam({ status: e.target.value })}>
                <option value="">{C.anyStatus}</option>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {statusWord(s)}
                  </option>
                ))}
              </select>
            </label>
            <label className="adm-field">
              <span className="adm-label">{C.service}</span>
              <select className="adm-select" value={serviceId} onChange={(e) => setParam({ serviceId: e.target.value })}>
                <option value="">{C.anyService}</option>
                {allServices.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.archivedAt ? C.archived(s.name) : s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="adm-field">
              <span className="adm-label">{C.sort}</span>
              <select className="adm-select" value={sort} onChange={(e) => setParam({ sort: e.target.value === 'start_desc' ? '' : e.target.value })}>
                {SORTS.map((s) => (
                  <option key={s} value={s}>
                    {C.sorts[s]}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {list.error ? (
          <p className="adm-panel-body adm-error" role="alert">
            {messageFor(list.error, 'admin')}
          </p>
        ) : null}
        {list.data && rows.length === 0 ? <p className="adm-panel-body adm-muted">{C.none}</p> : null}

        {wide ? (
          <table className="appts-table">
            <thead>
              <tr>
                {C.columns.map((c) => (
                  <th key={c} scope="col">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id}>
                  <td className="adm-num">{dayAndTime(a.startAt, timezone)}</td>
                  <td>
                    <Link to={`/admin/appointments/${a.id}`} state={{ background: location }}>
                      {fullName(a.client)}
                    </Link>
                  </td>
                  <td>{servicesName(a)}</td>
                  <td>{statusWord(a.status)}</td>
                  <td>{sourceWord(a.source)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <ul className="appts-rows">
            {rows.map((a) => (
              <li key={a.id}>
                <Link className="appts-row" to={`/admin/appointments/${a.id}`} state={{ background: location }}>
                  <span className="adm-row-name">{`${fullName(a.client)} · ${servicesName(a)}`}</span>
                  <span className="adm-row-meta">{`${dayAndTime(a.startAt, timezone)} · ${statusWord(a.status)} · ${sourceWord(a.source)}`}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {list.hasNextPage ? (
          <div className="adm-panel-body">
            <button type="button" className="adm-btn" disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
              {C.loadMore}
            </button>
          </div>
        ) : null}
      </section>
    </div>
  )
}

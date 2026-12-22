import { useId, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'react-toastify'
import { useAdminServices, useRemoveStandby, useStandby } from '../../api/endpoints/admin.js'
import { messageFor } from '../../api/errors.js'
import PageTitle from '../../layout/PageTitle.jsx'
import { formatDayShort, isRealDate } from '../../lib/salonTime.js'
import { useAnnounce } from './Announcer.jsx'
import StandbyAddDialog from './StandbyAddDialog.jsx'
import StandbyRow from './StandbyRow.jsx'
import { useBookFromStandby } from './useBookFromStandby.js'
import { STANDBY_COPY as C } from './adminCopy.js'
import { TZ_FALLBACK, fullName, shortName } from './adminTime.js'
import '../../css/admin/Standby.css'

function Entry({ entry, tz }) {
  const remove = useRemoveStandby()
  const announce = useAnnounce()
  const book = useBookFromStandby()
  const [error, setError] = useState('')
  const name = fullName(entry.client)
  return (
    <StandbyRow entry={entry} tz={tz}>
      <button type="button" className="adm-btn" aria-label={C.book(name)} onClick={(e) => book(entry, e).catch((err) => setError(messageFor(err, 'admin')))}>
        {C.bookWord}
      </button>
      <button
        type="button"
        className="adm-btn adm-btn--text"
        aria-label={C.remove(name)}
        disabled={remove.isPending}
        aria-busy={remove.isPending || undefined}
        onClick={() =>
          remove.mutateAsync(entry.id).then(
            () => {
              const said = C.removed(shortName(entry.client))
              toast(said)
              announce(said)
            },
            (err) => setError(messageFor(err, 'admin')),
          )
        }
      >
        {C.removeWord}
      </button>
      {error ? (
        <p className="adm-error" role="alert">
          {error}
        </p>
      ) : null}
    </StandbyRow>
  )
}

function Day({ date, entries, tz }) {
  const id = useId()
  const label = formatDayShort(date)
  return (
    <section className="adm-panel standby-day" aria-labelledby={id} data-day={date}>
      <div className="adm-panel-head">
        <h2 id={id}>{label}</h2>
      </div>
      <ul className="standby-list">
        {entries.map((e) => (
          <Entry key={e.id} entry={e} tz={tz} />
        ))}
      </ul>
    </section>
  )
}

// Standby (F7B-O): the waiting entries grouped by the day each client wants, oldest first, filtered by service and
// dates in the URL. Teion calls from here, books with the entry linked, removes, or adds for a client.
export default function StandbyPage() {
  const tz = TZ_FALLBACK
  const [params, setParams] = useSearchParams()
  const services = useAdminServices()
  const [adding, setAdding] = useState(false)
  const serviceId = params.get('serviceId') ?? ''
  const dateFrom = isRealDate(params.get('from')) ? params.get('from') : ''
  const dateTo = isRealDate(params.get('to')) ? params.get('to') : ''
  const list = useStandby({ serviceId, dateFrom, dateTo })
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

  const entries = list.data?.data ?? []
  const days = [...new Set(entries.map((e) => e.preferredDate))].sort()
  const choices = (services.data?.data ?? []).filter((s) => !s.archivedAt).sort((a, b) => a.displayOrder - b.displayOrder)

  return (
    <div className="adm-page standby">
      <header className="adm-head">
        <div>
          <PageTitle>{C.title}</PageTitle>
          <p className="adm-text adm-muted">{C.sub}</p>
        </div>
        <div className="adm-head-actions">
          <button type="button" className="adm-btn" onClick={() => setAdding(true)}>
            {C.addForClient}
          </button>
        </div>
      </header>
      <div className="adm-panel adm-panel-body standby-filters">
        <label className="adm-field">
          <span className="adm-label">{C.service}</span>
          <select className="adm-select" value={serviceId} onChange={(e) => setParam({ serviceId: e.target.value })}>
            <option value="">{C.anyService}</option>
            {choices.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="adm-field">
          <span className="adm-label">{C.from}</span>
          <input className="adm-input" type="date" value={dateFrom} onChange={(e) => setParam({ from: e.target.value })} />
        </label>
        <label className="adm-field">
          <span className="adm-label">{C.to}</span>
          <input className="adm-input" type="date" value={dateTo} onChange={(e) => setParam({ to: e.target.value })} />
        </label>
      </div>
      {list.error ? (
        <p className="adm-error" role="alert">
          {messageFor(list.error, 'admin')}
        </p>
      ) : null}
      {list.data && entries.length === 0 ? <p className="adm-text adm-muted">{C.none}</p> : null}
      {days.map((d) => (
        <Day key={d} date={d} entries={entries.filter((e) => e.preferredDate === d)} tz={tz} />
      ))}
      {adding ? <StandbyAddDialog open onClose={() => setAdding(false)} /> : null}
    </div>
  )
}

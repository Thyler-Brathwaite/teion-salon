import { useId } from 'react'
import { formatPhone } from '../../lib/phone.js'
import { TODAY_COPY } from './adminCopy.js'
import { clock, fullName, startsIn } from './adminTime.js'
import { servicesName } from '../../lib/appointmentText.js'

// The next confirmed client today who hasn't started (F7A-F); after the last, "No more clients today".
// While today's list is on its way, a placeholder at a real card's height holds the space, so nothing below
// moves when the card arrives (FE-TODAY-CLS-01/02).
export default function UpNext({ appointments, now, timezone, loading = false }) {
  const id = useId()
  if (loading) {
    return (
      <section className="adm-panel up-next up-next--loading" aria-labelledby={id} aria-busy="true">
        <div className="adm-panel-head">
          <h2 id={id}>{TODAY_COPY.upNext}</h2>
        </div>
        <div key="loading" className="adm-panel-body up-next-body">
          <p className="visually-hidden">{TODAY_COPY.loadingToday}</p>
          <p className="up-next-name" aria-hidden="true"><span className="today-bar" /></p>
          <p className="adm-text" aria-hidden="true"><span className="today-bar today-bar--wide" /></p>
          <p className="adm-text" aria-hidden="true"><span className="today-bar today-bar--short" /></p>
          <span className="up-next-call today-bar today-bar--button" aria-hidden="true" />
        </div>
      </section>
    )
  }
  const next = appointments
    .filter((a) => a.status === 'confirmed' && Date.parse(a.startAt) > now)
    .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt))[0]
  return (
    <section className="adm-panel up-next" aria-labelledby={id}>
      <div className="adm-panel-head">
        <h2 id={id}>{TODAY_COPY.upNext}</h2>
      </div>
      {next ? (
        <div key="card" className="adm-panel-body up-next-body">
          <p className="up-next-name">{fullName(next.client)}</p>
          <p className="adm-text">{`${clock(next.startAt, timezone)} · ${servicesName(next)}`}</p>
          <p className="adm-text adm-muted">{startsIn(next.startAt, now)}</p>
          {next.client?.phone ? (
            <a className="adm-btn up-next-call" href={`tel:${next.client.phone}`}>
              {`Call ${formatPhone(next.client.phone)}`}
            </a>
          ) : null}
        </div>
      ) : (
        <p className="adm-panel-body adm-text adm-muted">{TODAY_COPY.noMore}</p>
      )}
    </section>
  )
}

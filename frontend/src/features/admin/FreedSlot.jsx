import { useId, useState } from 'react'
import { useFreed, useStandbyCandidates } from '../../api/endpoints/admin.js'
import { messageFor } from '../../api/errors.js'
import { HoldStatus } from './HoldControls.jsx'
import StandbyRow from './StandbyRow.jsx'
import { HOLD_COPY, STANDBY_COPY as C } from './adminCopy.js'
import { dayAndTime, fullName } from './adminTime.js'
import { useBookFromStandby } from './useBookFromStandby.js'
import '../../css/admin/Standby.css'
import { useHoldAction } from './useHoldAction.js'

// Filling a freed slot (F7B-L, FE-ADM-14/17/18), on a cancelled appointment whose time is still ahead: the freed
// time, whether it is still free (from GET /admin/freed, today's cancellations), Hold while I call when the server
// says it can be held, and the standby clients for that day and service, oldest first, each with a call link and
// Book (the sheet with everything filled in and the hold linked).
export default function FreedSlot({ appointment: a, timezone }) {
  const titleId = useId()
  const freed = useFreed()
  const candidates = useStandbyCandidates(a.id)
  const holding = useHoldAction()
  const book = useBookFromStandby()
  const [released, setReleased] = useState(false)
  const [error, setError] = useState('')
  const info = freed.data?.data.find((f) => f.appointmentId === a.id) ?? null
  const hold = released ? null : (holding.made ?? info?.hold ?? null)
  const people = candidates.data?.data ?? []
  const free = info ? info.stillFree : null

  const onBook = (entry, e) =>
    book(entry, e, { startAt: free ? a.startAt : null, holdId: hold?.id ?? null }).catch((err) => setError(messageFor(err, 'admin')))

  return (
    <section className="detail-block freed-slot" aria-labelledby={titleId}>
      <h3 id={titleId} className="adm-h2">
        {C.freed(dayAndTime(a.startAt, timezone))}
      </h3>
      {free === null ? null : <p className="adm-text">{free ? C.stillFree : C.bookedAgain}</p>}
      {hold ? (
        <HoldStatus
          hold={hold}
          timezone={timezone}
          onReleased={() => {
            holding.clear()
            setReleased(true)
          }}
        />
      ) : null}
      {!hold && free && (info?.canHold || released) ? (
        <button
          type="button"
          className="adm-btn"
          disabled={holding.busy}
          aria-busy={holding.busy || undefined}
          onClick={async () => {
            if (await holding.hold({ serviceId: a.service.id, startAt: a.startAt })) setReleased(false)
          }}
        >
          {HOLD_COPY.holdWhileCalling}
        </button>
      ) : null}
      {holding.error || error ? (
        <p className="adm-error" role="alert">
          {holding.error || error}
        </p>
      ) : null}
      <h4 className="adm-label">{C.candidates}</h4>
      {candidates.data && people.length === 0 ? <p className="adm-small adm-muted">{C.noCandidates}</p> : null}
      <ul className="standby-list">
        {people.map((entry) => (
          <StandbyRow key={entry.id} entry={entry} tz={timezone} nameOnly>
            <button type="button" className="adm-btn" aria-label={C.book(fullName(entry.client))} onClick={(e) => onBook(entry, e)}>
              {C.bookWord}
            </button>
          </StandbyRow>
        ))}
      </ul>
    </section>
  )
}

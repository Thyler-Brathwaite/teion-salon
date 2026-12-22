import { useId, useState } from 'react'
import { useClosures, useDeleteClosure } from '../../api/endpoints/admin.js'
import { messageFor } from '../../api/errors.js'
import Dialog from '../../ui/Dialog.jsx'
import { useAnnounce } from './Announcer.jsx'
import ClosureDialog from './ClosureDialog.jsx'
import { TZ_FALLBACK } from './adminTime.js'
import { CLOSURES_COPY as C } from './scheduleCopy.js'
import { spanOf } from './scheduleTime.js'

// Reopen asks first: the closure's words would have to be typed again (F7C1-E)
function ReopenDialog({ closure, day, onClose }) {
  const titleId = useId()
  const remove = useDeleteClosure()
  const announce = useAnnounce()
  const [error, setError] = useState('')
  const reopen = () =>
    remove.mutateAsync(closure.id).then(
      () => {
        announce(C.reopened)
        onClose()
      },
      (e) => setError(messageFor(e, 'admin')),
    )
  return (
    <Dialog open onClose={onClose} labelledBy={titleId} variant="admin">
      <div className="cancel-dialog">
        <h2 id={titleId} className="adm-h2">
          {C.reopenTitle}
        </h2>
        <p className="adm-text">{C.reopenAsk(day)}</p>
        {error ? (
          <p className="adm-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="adm-row-acts">
          <button type="button" className="adm-btn adm-btn--primary" disabled={remove.isPending} aria-busy={remove.isPending} onClick={reopen}>
            {C.reopen}
          </button>
          <button type="button" className="adm-btn" onClick={onClose}>
            {C.keepClosed}
          </button>
        </div>
      </div>
    </Dialog>
  )
}

// Closures (F7C1-E, FE-ADM-21): the upcoming ones, oldest first (the server's order, from today), Add closure
// and Reopen.
export default function ClosuresTab() {
  const tz = TZ_FALLBACK
  const query = useClosures()
  const [adding, setAdding] = useState(false)
  const [reopening, setReopening] = useState(null)
  const rows = query.data?.data ?? []

  return (
    <div className="closures">
      <div className="schedule-actions">
        <button type="button" className="adm-btn adm-btn--primary" onClick={() => setAdding(true)}>
          {C.add}
        </button>
      </div>
      {query.isError ? (
        <p className="adm-error" role="alert">
          {messageFor(query.error, 'admin')}
        </p>
      ) : null}
      {query.data && !rows.length ? <p className="adm-text">{C.none}</p> : null}
      {rows.length ? (
        <ul className="adm-panel closures-list" aria-label={C.list}>
          {rows.map((c) => {
            const span = spanOf(c.startAt, c.endAt, tz, C.allDay)
            return (
              <li key={c.id} className="adm-row closures-row">
                <div>
                  <p className="adm-row-name">{[span.days, span.when, c.publicLabel?.trim() || C.closed].filter(Boolean).join(' · ')}</p>
                  {c.reason ? <p className="adm-row-meta">{C.onlyYou(c.reason)}</p> : null}
                </div>
                <div className="adm-row-acts">
                  <button type="button" className="adm-btn" aria-label={C.reopenLabel(span.days)} onClick={() => setReopening({ closure: c, day: span.days })}>
                    {C.reopen}
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      ) : null}
      {adding ? <ClosureDialog tz={tz} onClose={() => setAdding(false)} /> : null}
      {reopening ? <ReopenDialog {...reopening} onClose={() => setReopening(null)} /> : null}
    </div>
  )
}

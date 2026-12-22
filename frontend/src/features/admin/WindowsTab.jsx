import { useId, useState } from 'react'
import { useDeleteWindow, useUpdateWindow, useWindows } from '../../api/endpoints/admin.js'
import { messageFor } from '../../api/errors.js'
import Dialog from '../../ui/Dialog.jsx'
import { useAnnounce } from './Announcer.jsx'
import WindowDialog from './WindowDialog.jsx'
import { TZ_FALLBACK } from './adminTime.js'
import { WINDOWS_COPY as C } from './scheduleCopy.js'
import { spanOf } from './scheduleTime.js'

const taken = (e) => e?.code === 'INVALID_STATE_TRANSITION' && e.details?.reason === 'window_has_clients'

// Only an empty window can go; the server may still say places were taken meanwhile (NCW-09)
function DeleteDialog({ window: w, days, onClose }) {
  const titleId = useId()
  const remove = useDeleteWindow()
  const announce = useAnnounce()
  const [error, setError] = useState(null)
  const run = () =>
    remove.mutateAsync(w.id).then(() => {
      announce(C.deleted)
      onClose()
    }, setError)
  return (
    <Dialog open onClose={onClose} labelledBy={titleId} variant="admin">
      <div className="cancel-dialog">
        <h2 id={titleId} className="adm-h2">
          {C.deleteTitle}
        </h2>
        <p className="adm-text">{C.deleteAsk(days)}</p>
        {error ? (
          <p className="adm-error" role="alert">
            {taken(error) ? C.taken : messageFor(error, 'admin')}
          </p>
        ) : null}
        <div className="adm-row-acts">
          <button type="button" className="adm-btn adm-btn--primary" disabled={remove.isPending} aria-busy={remove.isPending} onClick={run}>
            {C.delete}
          </button>
          <button type="button" className="adm-btn" onClick={onClose}>
            {C.keep}
          </button>
        </div>
      </div>
    </Dialog>
  )
}

function WindowRow({ window: w, tz, onEdit, onDelete }) {
  const update = useUpdateWindow()
  const [error, setError] = useState('')
  const span = spanOf(w.opensAt, w.closesAt, tz, null)
  const full = Math.min(1, w.clientCount / w.maxClients)
  const turnOff = () => update.mutateAsync({ id: w.id, fields: { active: false }, version: w.version }).then(() => setError(''), (e) => setError(messageFor(e, 'admin')))
  return (
    <li className="adm-row window-row">
      <div className="window-main">
        <p className="adm-row-name">{[span.days, span.when].filter(Boolean).join(' · ')}</p>
        <p className="adm-row-meta">
          <span className="adm-num">{C.fill(w.clientCount, w.maxClients)}</span>
          {' · '}
          {w.active ? C.on : C.off}
          {w.note ? ` · ${w.note}` : ''}
        </p>
        <span className="window-fill" aria-hidden="true">
          <span style={{ '--fill': full }} />
        </span>
        {w.clientCount > 0 ? <p className="adm-small adm-muted">{C.taken}</p> : null}
        {error ? (
          <p className="adm-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      <div className="adm-row-acts">
        <button type="button" className="adm-btn" onClick={onEdit}>
          {C.edit}
        </button>
        {w.clientCount > 0 && w.active ? (
          <button type="button" className="adm-btn" disabled={update.isPending} aria-busy={update.isPending || undefined} onClick={turnOff}>
            {C.turnOff}
          </button>
        ) : null}
        <button type="button" className="adm-btn" disabled={w.clientCount > 0} onClick={() => onDelete({ window: w, days: span.days })}>
          {C.delete}
        </button>
      </div>
    </li>
  )
}

// New-client windows (F7C1-I, FE-ADM-22): newest first, each with its fill; add, edit, turn off, and delete
// only while no places are taken.
export default function WindowsTab() {
  const tz = TZ_FALLBACK
  const query = useWindows()
  const [editing, setEditing] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const rows = [...(query.data?.data ?? [])].sort((a, b) => Date.parse(b.opensAt) - Date.parse(a.opensAt))
  return (
    <div className="windows">
      <div className="schedule-actions">
        <button type="button" className="adm-btn adm-btn--primary" onClick={() => setEditing({ window: null })}>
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
          {rows.map((w) => (
            <WindowRow key={w.id} window={w} tz={tz} onEdit={() => setEditing({ window: w })} onDelete={setDeleting} />
          ))}
        </ul>
      ) : null}
      {editing ? <WindowDialog window={editing.window} tz={tz} onClose={() => setEditing(null)} /> : null}
      {deleting ? <DeleteDialog {...deleting} onClose={() => setDeleting(null)} /> : null}
    </div>
  )
}

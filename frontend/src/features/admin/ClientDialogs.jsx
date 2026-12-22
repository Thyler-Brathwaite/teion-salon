import { useId, useState } from 'react'
import { useClientStatus, useLinkClient, useRejectClient } from '../../api/endpoints/admin.js'
import { messageFor } from '../../api/errors.js'
import { singleLine } from '../../lib/singleLine.js'
import Dialog from '../../ui/Dialog.jsx'
import { useAnnounce } from './Announcer.jsx'
import { CLIENTS_COPY as C } from './adminCopy.js'
import { fullName } from './adminTime.js'

// A confirm dialog on the admin theme: title, a sentence, an optional reason, one action and Keep as is
function ConfirmDialog({ open, onClose, title, text, reasonLabel, reasonRequired = false, action, danger = false, busy, error, onConfirm }) {
  const titleId = useId()
  const reasonId = useId()
  const [reason, setReason] = useState('')
  const [missing, setMissing] = useState(false)
  const submit = () => {
    const text = singleLine(reason)
    if (reasonRequired && !text) return setMissing(true)
    setMissing(false)
    return onConfirm(text)
  }
  const shown = missing ? C.reasonNeeded : error
  return (
    <Dialog open={open} onClose={onClose} labelledBy={titleId} variant="admin">
      <div className="cancel-dialog">
        <h2 id={titleId} className="adm-h2">
          {title}
        </h2>
        <p className="adm-text">{text}</p>
        {reasonLabel ? (
          <div className="adm-field">
            <label className="adm-label" htmlFor={reasonId}>
              {reasonLabel}
            </label>
            <textarea id={reasonId} className="adm-textarea" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} data-autofocus />
          </div>
        ) : null}
        {shown ? (
          <p className="adm-error" role="alert">
            {shown}
          </p>
        ) : null}
        <div className="adm-row-acts">
          <button type="button" className={danger ? 'adm-btn adm-btn--danger' : 'adm-btn adm-btn--primary'} disabled={busy} aria-busy={busy} onClick={submit}>
            {action}
          </button>
          <button type="button" className="adm-btn" onClick={onClose}>
            {C.keep}
          </button>
        </div>
      </div>
    </Dialog>
  )
}

// Reject an application, with an optional private reason (09 §11.5; hard to undo, so it asks first)
export function RejectDialog({ client, open, onClose, onDone }) {
  const reject = useRejectClient()
  const announce = useAnnounce()
  const [error, setError] = useState('')
  const name = fullName(client)
  return (
    <ConfirmDialog
      open={open}
      onClose={onClose}
      title={C.rejectTitle(name)}
      text={C.rejectText}
      reasonLabel={C.privateReason}
      action={C.reject}
      danger
      busy={reject.isPending}
      error={error}
      onConfirm={(reason) =>
        reject.mutateAsync({ id: client.id, reason }).then(
          () => {
            announce(C.rejected(name))
            onDone?.()
            onClose()
          },
          (e) => setError(messageFor(e, 'admin')),
        )
      }
    />
  )
}

// Suspend, reinstate or reopen, each with a required reason (04 §2: POST …/status { status, reason })
export function StatusDialog({ client, status, open, onClose, onDone }) {
  const change = useClientStatus()
  const announce = useAnnounce()
  const [error, setError] = useState('')
  const name = fullName(client)
  return (
    <ConfirmDialog
      open={open}
      onClose={onClose}
      title={C.statusDialog[status](name)}
      text={C.statusText[status]}
      reasonLabel={C.reason}
      reasonRequired
      action={C.statusButton[status]}
      danger={status === 'suspended'}
      busy={change.isPending}
      error={error}
      onConfirm={(reason) =>
        change.mutateAsync({ id: client.id, status, reason }).then(
          (saved) => {
            announce(C.statusSaid[status])
            onDone?.(saved)
            onClose()
          },
          (e) => setError(messageFor(e, 'admin')),
        )
      }
    />
  )
}

// Link a walk-in record into this one (OD-2: owner-confirmed, never automatic; it can't be undone)
export function LinkDialog({ into, from, open, onClose }) {
  const link = useLinkClient()
  const announce = useAnnounce()
  const [error, setError] = useState('')
  return (
    <ConfirmDialog
      open={open}
      onClose={onClose}
      title={C.linkTitle(fullName(from), fullName(into))}
      text={C.linkText(fullName(into))}
      action={C.link}
      danger
      busy={link.isPending}
      error={error}
      onConfirm={() =>
        link.mutateAsync({ id: into.id, fromClientId: from.id }).then(
          () => {
            announce(C.linked)
            onClose()
          },
          (e) => setError(messageFor(e, 'admin')),
        )
      }
    />
  )
}

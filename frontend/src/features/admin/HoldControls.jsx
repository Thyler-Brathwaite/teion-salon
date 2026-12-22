import { useState } from 'react'
import { useExtendHold, useReleaseHold } from '../../api/endpoints/admin.js'
import { messageFor } from '../../api/errors.js'
import { useAnnounce } from './Announcer.jsx'
import { HOLD_COPY as C } from './adminCopy.js'
import { clock } from './adminTime.js'
import { useJustDone } from '../../lib/useJustDone.js'

// A live hold's end time with Extend (once) and Release (FE-ADM-17)
export function HoldStatus({ hold, timezone, compact = false, onReleased }) {
  const extend = useExtendHold()
  const release = useReleaseHold()
  const announce = useAnnounce()
  const [error, setError] = useState('')
  const [shown, setShown] = useState(hold)
  // The answer to Extend shows at once; a newer hold from the server replaces it
  const current = shown?.id === hold.id ? shown : hold

  const extendDone = useJustDone(extend)
  const act = (mutation, said) =>
    mutation.mutateAsync(current.id).then(
      (res) => {
        setError('')
        if (res?.hold) setShown(res.hold)
        announce(said(res?.hold ?? current))
        return true
      },
      (e) => {
        setError(messageFor(e, 'admin'))
        return false
      },
    )

  return (
    <div className="hold-status">
      <p className="adm-text">{C.heldUntil(clock(current.expiresAt, timezone))}</p>
      {compact ? null : (
        <div className="adm-row-acts">
          {current.extendedOnce ? (
            <span className="adm-small adm-muted">{C.extendedOnce}</span>
          ) : (
            <button type="button" className="adm-btn" disabled={extend.isPending} aria-busy={extend.isPending || undefined} data-done={extendDone ? '' : undefined} onClick={() => act(extend, (h) => C.heldUntil(clock(h.expiresAt, timezone)))}>
              {C.extend}
            </button>
          )}
          <button type="button" className="adm-btn" disabled={release.isPending} aria-busy={release.isPending || undefined} onClick={() => act(release, () => C.released).then((ok) => ok && onReleased?.())}>
            {C.release}
          </button>
        </div>
      )}
      {error ? (
        <p className="adm-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}

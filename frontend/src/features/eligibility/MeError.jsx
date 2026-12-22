import { messageFor } from '../../api/errors.js'

// GET /me failed (offline, a 5xx, the server waking up): say so, and offer to ask again (Review Focus 2).
export default function MeError({ error, onRetry, busy = false }) {
  return (
    <div className="app-notice" role="alert">
      <p className="app-body">{messageFor(error)}</p>
      <button type="button" className="app-button app-actions" onClick={onRetry} disabled={busy}>
        Try again
      </button>
    </div>
  )
}

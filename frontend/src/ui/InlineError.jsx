// An error inside a screen: the message, an optional Try again, and the reference Teion can look up
// in the logs (10 §6.2). Never a stack trace or raw JSON (FE-ERR-08): the parent passes plain text.
export default function InlineError({ message, requestId, onRetry, busy = false }) {
  return (
    <div className="inline-error" role="alert">
      <p className="inline-error-text">{message}</p>
      {onRetry ? (
        <button type="button" className="app-button" onClick={onRetry} disabled={busy}>
          Try again
        </button>
      ) : null}
      {requestId ? (
        <details className="inline-error-details">
          <summary>Error details</summary>
          <p>Reference {requestId}</p>
        </details>
      ) : null}
    </div>
  )
}

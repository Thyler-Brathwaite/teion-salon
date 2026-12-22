import { useId, useRef, useState } from 'react'
import { useMakeRegularsLink, useRegularsLink, useTurnRegularsLink } from '../../api/endpoints/admin.js'
import { messageFor } from '../../api/errors.js'
import { joinPath } from '../../lib/joinCode.js'
import { formatDayShort, salonDateOf } from '../../lib/salonTime.js'
import { useJustDone } from '../../lib/useJustDone.js'
import Dialog from '../../ui/Dialog.jsx'
import { REGULARS_COPY as C } from './adminCopy.js'
import { TZ_FALLBACK } from './adminTime.js'
import '../../css/admin/RegularsLink.css'

// The address Teion is on is the one his regulars get
const joinUrl = (code) => `${window.location.origin}${joinPath(code)}`

// The link while it works: send it, copy it. WhatsApp is a plain link (free): he picks the people there.
function Working({ url, until }) {
  const inputId = useId()
  const inputRef = useRef(null)
  const [copied, setCopied] = useState(null) // { isSuccess, submittedAt }, as useJustDone reads it
  const justCopied = useJustDone(copied ?? { isSuccess: false, submittedAt: 0 }, 2500)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied({ isSuccess: true, submittedAt: Date.now() })
    } catch {
      // No permission, or a browser without it: he can still copy it by hand
      setCopied({ isSuccess: false, submittedAt: Date.now() })
      inputRef.current?.focus()
      inputRef.current?.select()
    }
  }
  return (
    <>
      <div className="adm-field">
        <label className="visually-hidden" htmlFor={inputId}>
          {C.title}
        </label>
        <input id={inputId} ref={inputRef} className="adm-input" value={url} readOnly onFocus={(e) => e.target.select()} />
        <p className="adm-text">{C.until(until)}</p>
      </div>
      <div className="adm-row-acts">
        <a className="adm-btn adm-btn--primary" href={`https://wa.me/?text=${encodeURIComponent(C.message(url))}`} target="_blank" rel="noopener noreferrer">
          {C.whatsapp}
        </a>
        <button type="button" className="adm-btn" onClick={copy}>
          {C.copy}
        </button>
      </div>
      <p className="adm-text regulars-said" role="status">
        {justCopied ? C.copied : copied && !copied.isSuccess ? C.copyFailed : ''}
      </p>
    </>
  )
}

// Admin → Clients → Link for regulars (01 §3.58, OD-37): whoever signs up with it can book at once.
export default function RegularsLinkDialog({ onClose }) {
  const titleId = useId()
  const query = useRegularsLink()
  const make = useMakeRegularsLink()
  const turn = useTurnRegularsLink()
  const [asking, setAsking] = useState(false)
  const [openedAt] = useState(Date.now) // only for the words: the server decides whether it works
  const [error, setError] = useState(null)
  // After a failed read the link on hand may have stopped, so it isn't offered
  const link = query.isError ? null : query.data?.link
  const until = link ? formatDayShort(salonDateOf(link.expiresAt, TZ_FALLBACK)) : ''
  const ranOut = link && Date.parse(link.expiresAt) <= openedAt
  const busy = make.isPending || turn.isPending
  const failed = error ?? query.error

  const run = (mutation, vars) => {
    setError(null)
    mutation.mutateAsync(vars).then(() => setAsking(false), setError)
  }
  const turnButton = (to, primary) => (
    <button type="button" className={primary ? 'adm-btn adm-btn--primary' : 'adm-btn'} disabled={busy} aria-busy={turn.isPending || undefined} onClick={() => run(turn, to)}>
      {to === 'on' ? C.turnOn : C.turnOff}
    </button>
  )
  const makeButton = (label) => (
    <button type="button" className="adm-btn adm-btn--primary" disabled={busy} aria-busy={make.isPending || undefined} onClick={() => run(make)}>
      {label}
    </button>
  )

  let body = null
  if (asking) {
    body = (
      <>
        <p className="adm-text">{C.askText}</p>
        <div className="adm-row-acts">
          {makeButton(C.makeNew)}
          <button
            type="button"
            className="adm-btn"
            data-autofocus
            onClick={() => {
              setError(null)
              setAsking(false)
            }}
          >
            {C.keep}
          </button>
        </div>
      </>
    )
  } else if (link) {
    body = (
      <>
        {link.works ? <Working url={joinUrl(link.code)} until={until} /> : <p className="adm-text">{ranOut ? C.ranOut(until) : C.off}</p>}
        <div className="adm-row-acts">
          {link.works ? turnButton('off', false) : turnButton('on', true)}
          <button type="button" className="adm-btn" disabled={busy} onClick={() => setAsking(true)}>
            {C.makeNew}
          </button>
        </div>
      </>
    )
  } else if (query.isError) {
    body = (
      <div className="adm-row-acts">
        <button type="button" className="adm-btn" disabled={query.isFetching} aria-busy={query.isFetching || undefined} onClick={() => query.refetch()}>
          {C.tryAgain}
        </button>
      </div>
    )
  } else if (query.data) {
    body = <div className="adm-row-acts">{makeButton(C.make)}</div>
  }

  return (
    <Dialog open onClose={onClose} labelledBy={titleId} variant="admin" focusKey={asking}>
      <div className="regulars-dialog">
        <h2 id={titleId} className="adm-h2">
          {C.title}
        </h2>
        {asking ? null : <p className="adm-text">{C.text}</p>}
        {body}
        {failed ? (
          <p className="adm-error" role="alert">
            {messageFor(failed, 'admin')}
          </p>
        ) : null}
        {asking ? null : (
          <div className="adm-row-acts">
            <button type="button" className="adm-btn adm-btn--text regulars-close" onClick={onClose}>
              {C.close}
            </button>
          </div>
        )}
      </div>
    </Dialog>
  )
}

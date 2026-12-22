import { useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { toast } from 'react-toastify'
import { useMarkSeen, useProblems, useRetryEmail, useRetryEmailsByCause } from '../../api/endpoints/admin.js'
import { messageFor } from '../../api/errors.js'
import PageTitle from '../../layout/PageTitle.jsx'
import { salonDateOf } from '../../lib/salonTime.js'
import { useAnnounce } from './Announcer.jsx'
import { PROBLEM_COPY as C, TODAY_COPY } from './adminCopy.js'
import { TZ_FALLBACK, clock, dayAndTime, useNow } from './adminTime.js'
import '../../css/admin/Problems.css'
import { useJustDone } from '../../lib/useJustDone.js'

// "10:10 AM" today, "Tue 3 Nov, 9:00 AM" on another day
function when(iso, now, tz) {
  return salonDateOf(iso, tz) === salonDateOf(new Date(now).toISOString(), tz) ? clock(iso, tz) : dayAndTime(iso, tz)
}

// Not seen yet, or it happened again after it was seen (F7B-F)
const isNew = (p) => !p.seenAt || Date.parse(p.lastSeenAt) > Date.parse(p.seenAt)

function Section({ title, children }) {
  const id = useId()
  return (
    <section className="adm-panel problems-section" aria-labelledby={id}>
      <div className="adm-panel-head">
        <h2 id={id}>{title}</h2>
      </div>
      {children}
    </section>
  )
}

function useToggle() {
  const [open, setOpen] = useState(false)
  const id = useId()
  return { open, id, button: { 'aria-expanded': open, 'aria-controls': id, onClick: () => setOpen((o) => !o) } }
}

// One failed email in a group's details, with its own Retry and refusal
function FailedEmail({ email, now, tz }) {
  const retry = useRetryEmail()
  const announce = useAnnounce()
  const [state, setState] = useState({})
  const kind = TODAY_COPY.emailKinds[email.eventType] ?? TODAY_COPY.emailOther
  const run = () =>
    retry.mutateAsync(email.id).then(
      () => {
        setState({ done: true })
        announce(C.sendingAgain)
      },
      (e) => setState({ error: messageFor(e, 'admin') }),
    )
  return (
    <li className="problems-email">
      <p className="adm-text">{[kind, C.recipient[email.recipientKind] ?? C.recipient.client, when(email.createdAt, now, tz)].join(' · ')}</p>
      {state.done ? (
        <span className="adm-small adm-muted">{C.sendingAgain}</span>
      ) : (
        <button type="button" className="adm-btn" disabled={retry.isPending} aria-busy={retry.isPending || undefined} onClick={run}>
          {C.retry}
        </button>
      )}
      {state.error ? (
        <p className="adm-error" role="alert">
          {state.error}
        </p>
      ) : null}
    </li>
  )
}

// One cause of failed emails: one line however many (owner 2026-11-08), Retry all, and the latest few
function EmailGroup({ group, now, tz }) {
  const retryAll = useRetryEmailsByCause()
  const retryAllDone = useJustDone(retryAll)
  const announce = useAnnounce()
  const details = useToggle()
  const [error, setError] = useState('')
  const run = () =>
    retryAll.mutateAsync(group.cause).then(
      ({ retried, remaining }) => {
        setError('')
        const said = C.retrying(retried, remaining)
        toast(said)
        announce(said)
      },
      (e) => setError(messageFor(e, 'admin')),
    )
  return (
    <li className="adm-row problems-row" data-row="">
      <div>
        <p className="adm-row-name">{C.cause[group.cause] ?? C.cause.other}</p>
        <p className="adm-row-meta">{C.emailsMeta(group.count, when(group.lastAt, now, tz))}</p>
      </div>
      <div className="adm-row-acts">
        <button type="button" className="adm-btn adm-btn--text" {...details.button}>
          {C.showDetails}
        </button>
        <button type="button" className="adm-btn" disabled={retryAll.isPending} aria-busy={retryAll.isPending || undefined} data-done={retryAllDone ? '' : undefined} onClick={run}>
          {C.retryAll}
        </button>
      </div>
      {details.open ? (
        <ul id={details.id} className="problems-details" aria-label={C.latest}>
          {group.latest.map((e) => (
            <FailedEmail key={e.id} email={e} now={now} tz={tz} />
          ))}
        </ul>
      ) : null}
      {error ? (
        <p className="adm-error" role="alert">
          {error}
        </p>
      ) : null}
    </li>
  )
}

function sentenceFor(p) {
  if (p.kind === 'unavailable') return C.unavailable[p.errCode] ?? C.unavailable.other
  return C.kind[p.kind] ?? C.kind.other
}

// One kind of site problem: the sentence, how often and how many people, Seen, and the details
function ProblemRow({ problem: p, now, tz, onSeen, seen }) {
  const details = useToggle()
  const [copied, setCopied] = useState(false)
  const copy = () =>
    navigator.clipboard?.writeText(p.lastRequestId).then(
      () => setCopied(true),
      () => {},
    )
  return (
    <li className="adm-row problems-row" data-row={seen ? undefined : ''} data-seen-row={seen ? '' : undefined}>
      <div>
        <p className="adm-row-name">{sentenceFor(p)}</p>
        <p className="adm-row-meta">{C.problemMeta(p.count, p.people, when(p.lastSeenAt, now, tz))}</p>
      </div>
      <div className="adm-row-acts">
        <button type="button" className="adm-btn adm-btn--text" {...details.button}>
          {C.showDetails}
        </button>
        {seen ? null : (
          <button type="button" className="adm-btn" onClick={() => onSeen(p)}>
            {C.seen}
          </button>
        )}
      </div>
      {details.open ? (
        <dl id={details.id} className="problems-details problems-facts">
          <div>
            <dt>{C.where}</dt>
            <dd>
              <code>{p.area}</code>
              {p.errName ? <span className="adm-muted">{` · ${p.errName}${p.errCode ? ` ${p.errCode}` : ''}`}</span> : null}
            </dd>
          </div>
          <div>
            <dt>{C.firstLast}</dt>
            <dd>{C.firstAndLast(when(p.firstSeenAt, now, tz), when(p.lastSeenAt, now, tz))}</dd>
          </div>
          {p.lastRequestId ? (
            <div>
              <dt>{C.requestId}</dt>
              <dd>
                <code>{p.lastRequestId}</code>{' '}
                <button type="button" className="adm-btn adm-btn--text" aria-label={C.copyLabel} onClick={copy}>
                  {C.copy}
                </button>
                {copied ? <span className="adm-small adm-muted">{C.copied}</span> : null}
              </dd>
            </div>
          ) : null}
        </dl>
      ) : null}
    </li>
  )
}

// The Problems page (F7B-F): failed emails by cause and site problems by kind, one line each, so even a
// flood reads as a few lines. Seen tucks a line away until it happens again. No polling: Refresh and focus.
export default function ProblemsPage() {
  const tz = TZ_FALLBACK
  const now = useNow()
  const queryClient = useQueryClient()
  const { data, isError, error } = useProblems()
  const markSeen = useMarkSeen()
  const announce = useAnnounce()
  // Seen answers are kept until the server's list shows them, so a line stays tucked away on the refetch
  const [seenNow, setSeenNow] = useState({})
  const [seenError, setSeenError] = useState('')

  const problems = (data?.problems ?? []).map((p) => {
    const mine = seenNow[p.id]
    return mine && (!p.seenAt || Date.parse(mine) > Date.parse(p.seenAt)) ? { ...p, seenAt: mine } : p
  })
  const open = problems.filter(isNew)
  const folded = problems.filter((p) => !isNew(p))
  const groups = data?.emailGroups ?? []

  const onSeen = (p) =>
    markSeen.mutateAsync(p.id).then(
      (row) => {
        setSeenError('')
        setSeenNow((s) => ({ ...s, [p.id]: row.seenAt }))
        announce(C.markedSeen)
      },
      (e) => setSeenError(messageFor(e, 'admin')),
    )

  const any = groups.length > 0 || problems.length > 0
  return (
    <div className="adm-page problems">
      <header className="adm-head">
        <div>
          <PageTitle>{C.title}</PageTitle>
          <p className="adm-text adm-muted">{C.sub}</p>
        </div>
        <div className="adm-head-actions">
          <button type="button" className="adm-btn" onClick={() => queryClient.invalidateQueries({ queryKey: ['admin'] })}>
            {TODAY_COPY.refresh}
          </button>
        </div>
      </header>
      {isError ? (
        <p className="adm-error" role="alert">
          {messageFor(error, 'admin')}
        </p>
      ) : null}
      {data && !any ? <p className="adm-text">{C.nothing}</p> : null}
      {data && any ? (
        <>
          <Section title={C.emailsTitle}>
            {groups.length ? (
              <ul className="problems-list">
                {groups.map((g) => (
                  <EmailGroup key={g.cause} group={g} now={now} tz={tz} />
                ))}
              </ul>
            ) : (
              <p className="adm-panel-body adm-text adm-muted">{C.noEmails}</p>
            )}
          </Section>
          <Section title={C.siteTitle}>
            {open.length ? (
              <ul className="problems-list">
                {open.map((p) => (
                  <ProblemRow key={p.id} problem={p} now={now} tz={tz} onSeen={onSeen} />
                ))}
              </ul>
            ) : (
              <p className="adm-panel-body adm-text adm-muted">{C.noSite}</p>
            )}
            {seenError ? (
              <p className="adm-panel-body adm-error" role="alert">
                {seenError}
              </p>
            ) : null}
            {folded.length ? (
              <details className="problems-seen">
                <summary>{C.seenFold(folded.length)}</summary>
                <ul className="problems-list">
                  {folded.map((p) => (
                    <ProblemRow key={p.id} problem={p} now={now} tz={tz} seen />
                  ))}
                </ul>
              </details>
            ) : null}
          </Section>
        </>
      ) : null}
    </div>
  )
}

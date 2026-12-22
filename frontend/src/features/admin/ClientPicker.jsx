import { useEffect, useId, useState } from 'react'
import { useAdminClients, useApproveClient, useCreateWalkIn } from '../../api/endpoints/admin.js'
import { messageFor } from '../../api/errors.js'
import { hashText, intentKey, settleIntent } from '../../lib/idempotency.js'
import { formatPhone, normalisePhone } from '../../lib/phone.js'
import { BOOK_COPY as C, TODAY_COPY } from './adminCopy.js'
import { fullName } from './adminTime.js'

function useDebounced(value, ms) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setSettled(value), ms)
    return () => clearTimeout(id)
  }, [value, ms])
  return settled
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function WalkInForm({ onCreated, onBack }) {
  const create = useCreateWalkIn()
  const [f, setF] = useState({ firstName: '', lastName: '', phone: '', email: '', tier: 'new' })
  const [errors, setErrors] = useState({})
  const ids = { first: useId(), last: useId(), phone: useId(), email: useId(), tier: useId() }
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))

  const submit = (e) => {
    e.preventDefault()
    const firstName = f.firstName.trim()
    const lastName = f.lastName.trim()
    const phone = normalisePhone(f.phone)
    const email = f.email.trim().toLowerCase()
    const next = {}
    if (!firstName || !lastName) next.name = C.nameNeeded
    if (!phone) next.phone = C.phoneNeeded
    if (email && !EMAIL.test(email)) next.email = C.emailBad
    setErrors(next)
    if (Object.keys(next).length) return
    const body = { firstName, lastName, phone, ...(email ? { email } : {}), tier: f.tier }
    // One key per walk-in form intent, reused on a retry of the same body (B6c, F7B-Q)
    const intent = `admin-walkin:${hashText(JSON.stringify(body))}`
    create.mutate(
      { body, idempotencyKey: intentKey(intent) },
      {
        onSuccess: (client) => {
          settleIntent(intent, null)
          // The server keeps an email that is already on another client off this record (B6c, F7B-P)
          onCreated(client, { emailDropped: Boolean(email) && !client.email })
        },
        onError: (err) => {
          settleIntent(intent, err)
          setErrors({ form: messageFor(err, 'admin') })
        },
      },
    )
  }

  return (
    <form className="walkin" onSubmit={submit} noValidate>
      <div className="walkin-names">
        <div className="adm-field">
          <label className="adm-label" htmlFor={ids.first}>
            {C.firstName}
          </label>
          <input id={ids.first} className="adm-input" value={f.firstName} onChange={set('firstName')} maxLength={50} autoComplete="off" data-autofocus />
        </div>
        <div className="adm-field">
          <label className="adm-label" htmlFor={ids.last}>
            {C.lastName}
          </label>
          <input id={ids.last} className="adm-input" value={f.lastName} onChange={set('lastName')} maxLength={50} autoComplete="off" />
        </div>
      </div>
      {errors.name ? <p className="adm-error">{errors.name}</p> : null}
      <div className="adm-field">
        <label className="adm-label" htmlFor={ids.phone}>
          {C.phone}
        </label>
        <input id={ids.phone} className="adm-input" type="tel" inputMode="tel" value={f.phone} onChange={set('phone')} autoComplete="off" />
      </div>
      {errors.phone ? <p className="adm-error">{errors.phone}</p> : null}
      <div className="adm-field">
        <label className="adm-label" htmlFor={ids.email}>
          {C.emailOptional}
        </label>
        <input id={ids.email} className="adm-input" type="email" inputMode="email" value={f.email} onChange={set('email')} maxLength={254} autoComplete="off" />
      </div>
      {errors.email ? <p className="adm-error">{errors.email}</p> : null}
      <fieldset className="walkin-tier">
        <legend className="adm-label">{C.tierLegend}</legend>
        {['new', 'returning'].map((tier) => (
          <label key={tier} className="adm-choice">
            <input type="radio" name={ids.tier} value={tier} checked={f.tier === tier} onChange={set('tier')} />
            {C.tier[tier]}
          </label>
        ))}
      </fieldset>
      {errors.form ? (
        <p className="adm-error" role="alert">
          {errors.form}
        </p>
      ) : null}
      <div className="adm-row-acts">
        <button type="submit" className="adm-btn" disabled={create.isPending} aria-busy={create.isPending || undefined}>
          {C.addClient}
        </button>
        <button type="button" className="adm-btn adm-btn--text" onClick={onBack}>
          {C.cancelWalkIn}
        </button>
      </div>
    </form>
  )
}

// "Who's calling?" (F7A-H): a search box over GET /admin/clients?q= (300 ms after typing, trimmed, at most
// 50 characters, FE-ADM-06) with its results listed under it, as an APG combobox. The list is inline, not a
// popover, so it stays inside the modal sheet. Clients not approved are listed apart, with Approve when pending.
export default function ClientPicker({ onChoose }) {
  const [text, setText] = useState('')
  const [walkIn, setWalkIn] = useState(false)
  const [active, setActive] = useState(-1)
  const [approveError, setApproveError] = useState(null)
  const q = useDebounced(text.trim().slice(0, 50), 300)
  const clients = useAdminClients({ q, limit: 8 }, { enabled: q.length > 0 })
  const approve = useApproveClient()
  const inputId = useId()
  const listId = useId()

  if (walkIn) return <WalkInForm onCreated={onChoose} onBack={() => setWalkIn(false)} />

  const rows = q ? (clients.data?.data ?? []) : []
  const approved = rows.filter((c) => c.status === 'approved')
  const others = rows.filter((c) => c.status !== 'approved')
  const expanded = approved.length > 0
  const optionId = (i) => `${listId}-${i}`

  const onKeyDown = (e) => {
    if (!expanded) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((i) => (i + 1) % approved.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => (i <= 0 ? approved.length - 1 : i - 1))
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault()
      onChoose(approved[active])
    }
  }

  return (
    <div className="picker">
      <label className="adm-label" htmlFor={inputId}>
        {C.who}
      </label>
      <input
        id={inputId}
        className="adm-input"
        role="combobox"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={expanded && active >= 0 ? optionId(active) : undefined}
        placeholder={C.searchHint}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setActive(-1)
        }}
        onKeyDown={onKeyDown}
        autoComplete="off"
        data-autofocus
      />
      <ul id={listId} role="listbox" aria-label={C.clients} className="picker-list" hidden={!expanded}>
        {approved.map((c, i) => (
          <li
            key={c.id}
            id={optionId(i)}
            role="option"
            aria-selected={i === active}
            aria-label={`${fullName(c)}, ${formatPhone(c.phone) ?? ''}, ${C.tier[c.tier]}`}
            className="picker-option"
            onClick={() => onChoose(c)}
            onPointerMove={() => setActive(i)}
          >
            <span className="picker-name">{fullName(c)}</span>
            <span className="adm-muted">{formatPhone(c.phone)}</span>
            <span className="adm-muted">{C.tier[c.tier]}</span>
          </li>
        ))}
      </ul>
      {q && clients.data && rows.length === 0 ? <p className="adm-text adm-muted">{C.noMatches}</p> : null}
      {others.length ? (
        <ul className="picker-others" aria-label={C.notApproved}>
          {others.map((c) => (
            <li key={c.id} className="picker-other">
              <span>{`${fullName(c)} · ${C.status[c.status] ?? c.status}`}</span>
              {c.status === 'pending' ? (
                <button
                  type="button"
                  className="adm-btn"
                  aria-label={C.approveName(fullName(c))}
                  disabled={approve.isPending}
                  aria-busy={(approve.isPending && approve.variables === c.id) || undefined}
                  onClick={() =>
                    approve.mutateAsync(c.id).then(
                      () => onChoose({ ...c, status: 'approved' }),
                      (e) => setApproveError(messageFor(e, 'admin')),
                    )
                  }
                >
                  {TODAY_COPY.approve}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {approveError ? (
        <p className="adm-error" role="alert">
          {approveError}
        </p>
      ) : null}
      <button type="button" className="adm-btn adm-btn--text picker-walkin" onClick={() => setWalkIn(true)}>
        <span aria-hidden="true">+ </span>
        {C.walkIn}
      </button>
    </div>
  )
}


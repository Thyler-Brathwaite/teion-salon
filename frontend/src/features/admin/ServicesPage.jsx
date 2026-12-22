import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAdminServices, useMoveService, useRestoreService } from '../../api/endpoints/admin.js'
import PageTitle from '../../layout/PageTitle.jsx'
import ServiceDialog from './ServiceDialog.jsx'
import { refusalText, serviceLine, serviceMarker, serviceSections } from './serviceList.js'
import { SERVICES_COPY as C } from './servicesCopy.js'
import '../../css/admin/Services.css'

// Admin → Services (pricing part 2, P2-I): Teion's list in the clients' order. Each row links to its form
// (?edit=<id>, so Back and reload keep it); Move up / down swap it with its neighbour (P2-E).

const Chevron = ({ up }) => (
  <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
    <path d={up ? 'M5 12l5-5 5 5' : 'M5 8l5 5 5-5'} fill="none" stroke="currentColor" strokeWidth="2" />
  </svg>
)

function ServiceRow({ service, first, last, movable, onMove, busy }) {
  const marker = serviceMarker(service)
  return (
    <li className="svc-row">
      <Link className="svc-link" to={{ search: `?edit=${encodeURIComponent(service.id)}` }}>
        <span className="svc-name">{service.name}</span>
        <span className="svc-meta">{serviceLine(service)}</span>
        {marker ? <span className={`adm-pill svc-mark${marker.hidden ? ' svc-mark--hidden' : ''}`}>{marker.text}</span> : null}
      </Link>
      {movable ? (
        <span className="svc-moves">
          <button type="button" className="svc-move" aria-label={C.moveUp(service.name)} disabled={first || busy} onClick={() => onMove(service, 'up')}>
            <Chevron up />
          </button>
          <button type="button" className="svc-move" aria-label={C.moveDown(service.name)} disabled={last || busy} onClick={() => onMove(service, 'down')}>
            <Chevron />
          </button>
        </span>
      ) : null}
    </li>
  )
}

export default function ServicesPage() {
  const query = useAdminServices()
  const move = useMoveService()
  const restore = useRestoreService()
  const [notice, setNotice] = useState('')
  const { sections, archived, count } = serviceSections(query.data?.data)
  // The open form lives in the URL (?edit=<id> or ?new=1), so Back closes it and a reload keeps it
  const [params, setParams] = useSearchParams()
  const editId = params.get('edit')
  const editing = editId ? query.data?.data?.find((s) => s.id === editId) : null
  const formOpen = params.get('new') === '1' || Boolean(editing)
  const closeForm = () => setParams({})
  const formDone = (message) => {
    setNotice(message)
    closeForm()
  }

  const onMove = (service, direction) => {
    setNotice('')
    move.mutate({ id: service.id, direction, version: service.version }, { onError: (error) => setNotice(refusalText(error, { direction })) })
  }
  const onRestore = (service) => {
    setNotice('')
    restore.mutate(service.id, {
      onSuccess: () => setNotice(C.restored(service.name)),
      onError: (error) => setNotice(refusalText(error, { name: service.name })),
    })
  }

  return (
    <section className="adm-page svc-page">
      <div className="svc-head">
        <PageTitle>{C.title}</PageTitle>
        {query.data ? <p className="adm-text adm-muted">{C.count(count)}</p> : null}
        <Link className="adm-btn adm-btn--primary" to={{ search: '?new=1' }}>
          {C.newService}
        </Link>
      </div>
      <p className="adm-text svc-notice" role="status">
        {notice}
      </p>
      {query.isError ? (
        <div className="adm-panel adm-panel-body">
          <p className="adm-error">{C.loadError}</p>
          <button type="button" className="adm-btn" onClick={() => query.refetch()}>
            {C.retry}
          </button>
        </div>
      ) : null}
      {sections.map((section) => (
        <section key={section.key} className="adm-panel svc-group" aria-labelledby={`svc-${section.key}`}>
          <div className="adm-panel-head">
            <h2 id={`svc-${section.key}`}>{section.name}</h2>
          </div>
          <ul className="svc-list">
            {section.services.map((service, i) => (
              <ServiceRow
                key={service.id}
                service={service}
                first={i === 0}
                last={i === section.services.length - 1}
                movable={section.services.length > 1}
                onMove={onMove}
                busy={move.isPending}
              />
            ))}
          </ul>
        </section>
      ))}
      {archived.length ? (
        <details className="adm-panel svc-archived">
          <summary>{C.archived(archived.length)}</summary>
          <ul className="svc-list">
            {archived.map((service) => (
              <li key={service.id} className="svc-row">
                <Link className="svc-link" to={{ search: `?edit=${encodeURIComponent(service.id)}` }}>
                  <span className="svc-name">{service.name}</span>
                  <span className="svc-meta">{serviceLine(service)}</span>
                </Link>
                <button type="button" className="adm-btn" aria-label={C.restoreNamed(service.name)} disabled={restore.isPending} aria-busy={(restore.isPending && restore.variables === service.id) || undefined} onClick={() => onRestore(service)}>
                  {C.restore}
                </button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {formOpen ? <ServiceDialog key={editId ?? 'new'} service={editing} onClose={closeForm} onDone={formDone} /> : null}
    </section>
  )
}

import { formatPhone } from '../../lib/phone.js'
import { formatDayShort, salonDateOf } from '../../lib/salonTime.js'
import { STANDBY_COPY as C } from './adminCopy.js'
import { fullName } from './adminTime.js'

// One person waiting: what they want, the call link, and the actions (the Standby page and a freed slot's call list)
export default function StandbyRow({ entry, tz, nameOnly = false, children }) {
  const c = entry.client
  return (
    <li className="adm-row standby-row">
      <div>
        <p className="adm-row-name">{nameOnly ? fullName(c) : `${fullName(c)} · ${entry.serviceName}`}</p>
        <p className="adm-row-meta">{[C.part[entry.partOfDay] ?? C.part.any, entry.note || null, C.added(formatDayShort(salonDateOf(entry.createdAt, tz)))].filter(Boolean).join(' · ')}</p>
      </div>
      <div className="adm-row-acts">
        {c?.phone ? (
          <a className="adm-btn" href={`tel:${c.phone}`}>
            {C.call(formatPhone(c.phone))}
          </a>
        ) : null}
        {children}
      </div>
    </li>
  )
}

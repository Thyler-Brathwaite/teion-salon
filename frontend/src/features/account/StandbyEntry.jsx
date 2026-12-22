import { useState } from 'react'
import { formatDayShort, formatStandbyUntil } from '../../lib/salonTime.js'
import { SITE } from '../../seo/site.js'
import { COPY } from './accountCopy.js'

// One standby entry (mockup #standby, F5-M). When it leaves the list is the server's removeAt; Leave
// asks first, inline.
export default function StandbyEntry({ entry, onLeave, leaving }) {
  const [asking, setAsking] = useState(false)
  const day = formatDayShort(entry.preferredDate)
  return (
    <li className="appt standby-entry" id={`standby-${entry.id}`} tabIndex={-1}>
      <p className="app-item">{COPY.entryTitle(entry.serviceName, day)}</p>
      <p className="appt-meta">{COPY.entryPart(entry.partOfDay)}</p>
      {/* The server's removeAt only; without a usable one the line is left out, never guessed or crashed on */}
      {Number.isNaN(Date.parse(entry.removeAt ?? '')) ? null : <p className="appt-meta">{formatStandbyUntil(entry.removeAt, SITE.timezone)}</p>}
      {asking ? (
        <div className="standby-ask">
          <p className="app-body">{COPY.leaveQuestion(entry.serviceName, day)}</p>
          <div className="standby-ask-actions">
            <button type="button" className="app-button" disabled={leaving} onClick={() => onLeave(entry)}>
              {COPY.leave}
            </button>
            <button type="button" className="app-button app-button-outline" onClick={() => setAsking(false)}>
              {COPY.stay}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="app-button app-button-outline standby-leave" onClick={() => setAsking(true)}>
          {COPY.leaveList}
        </button>
      )}
    </li>
  )
}

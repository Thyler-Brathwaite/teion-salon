import { useId, useMemo, useState } from 'react'
import { useAdminDay, useNextOpenings, useOpeningHours } from '../../api/endpoints/admin.js'
import { addMonthsClamped, formatDayShort } from '../../lib/salonTime.js'
import MonthCalendar from '../booking/MonthCalendar.jsx'
import { BOOK_COPY as C } from './adminCopy.js'
import { clock } from './adminTime.js'
import { startReason } from './overrideCopy.js'

const weekdayOf = (date) => new Date(`${date}T12:00:00Z`).getUTCDay()

// Open weekdays can be picked; closed ones and days before today can't (the day view shows the rest)
function monthDays(month, hours, today) {
  const [y, m] = month.split('-').map(Number)
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const days = {}
  for (let d = 1; d <= count; d += 1) {
    const date = `${month}-${String(d).padStart(2, '0')}`
    const open = (hours.find((h) => h.weekday === weekdayOf(date))?.intervals ?? []).length > 0
    days[date] = date < today ? 'past' : open ? 'available' : 'closed'
  }
  return days
}

// A visit being moved doesn't block its own new time: the server frees its old time in the same step (RSC-02b).
// Its present start stays blocked, since moving there changes nothing.
const blockersFor = (start, moving) =>
  moving && start.startAt !== moving.startAt ? start.blockedBy.filter((b) => b.appointmentId !== moving.id) : start.blockedBy

function DayTimes({ serviceIds, lengthMinutes, date, timezone, moving, onChoose }) {
  const day = useAdminDay(serviceIds, date, { lengthMinutes })
  const legendId = useId()
  const name = useId()
  if (!day.data) return <div className="when-loading" aria-hidden="true" />
  return (
    <div className="when-times" role="radiogroup" aria-labelledby={legendId}>
      <p id={legendId} className="adm-label">
        {C.timesOn(formatDayShort(date))}
      </p>
      <div className="when-grid">
        {day.data.starts.map((s) => {
          const why = startReason(blockersFor(s, moving))
          return (
            <label key={s.startAt} className="when-time" data-blocked={why.text ? (why.selectable ? 'soft' : 'hard') : undefined}>
              <input
                type="radio"
                name={name}
                aria-label={why.text ? `${clock(s.startAt, timezone)} ${why.text}` : clock(s.startAt, timezone)}
                disabled={!why.selectable}
                onChange={() => onChoose({ date, startAt: s.startAt })}
              />
              <span className="adm-num">{clock(s.startAt, timezone)}</span>
              {why.text ? <span className="when-why">{why.text}</span> : null}
            </label>
          )
        })}
      </div>
    </div>
  )
}

// "When?" (F7A-H): the next free starts first (GET /admin/availability/next), then "Pick a day": a month
// calendar and that day's 15-minute starts from the admin day view, each blocked one with its reason.
// Several services and a length Teion set ask both for the whole block (P1-I).
export default function WhenStep({ serviceIds, lengthMinutes = null, today, day, timezone, notice, moving = null, onChoose }) {
  const next = useNextOpenings(serviceIds, { lengthMinutes })
  const hours = useOpeningHours()
  const [picking, setPicking] = useState(false)
  const [focused, setFocused] = useState(day && day > today ? day : today)
  const [picked, setPicked] = useState(null)
  const days = useMemo(() => (hours.data ? monthDays(focused.slice(0, 7), hours.data.days, today) : null), [hours.data, focused, today])

  return (
    <div className="when">
      {notice ? (
        <p className="adm-error when-notice" role="alert">
          {notice}
        </p>
      ) : null}
      <p className="adm-label">{C.nextOpenings}</p>
      {next.data ? (
        next.data.starts.length ? (
          <ul className="when-next" aria-label={C.nextOpenings}>
            {next.data.starts.map((s) => (
              <li key={s.startAt}>
                <button type="button" className="adm-btn when-opening" onClick={() => onChoose({ date: s.date, startAt: s.startAt })}>
                  {`${formatDayShort(s.date)}, ${clock(s.startAt, timezone)}`}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="adm-text adm-muted">{C.noOpenings}</p>
        )
      ) : (
        <div className="when-loading" aria-hidden="true" />
      )}
      {picking ? (
        <div className="when-pick">
          <MonthCalendar
            focused={focused}
            onFocusChange={setFocused}
            days={days}
            today={today}
            lastDay={addMonthsClamped(today, 6)}
            selected={picked}
            onSelect={setPicked}
          />
          {picked ? <DayTimes serviceIds={serviceIds} lengthMinutes={lengthMinutes} date={picked} timezone={timezone} moving={moving} onChoose={onChoose} /> : null}
        </div>
      ) : (
        <button type="button" className="adm-btn" onClick={() => setPicking(true)}>
          {C.pickDay}
        </button>
      )}
    </div>
  )
}

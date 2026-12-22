import { useId } from 'react'
import { Link } from 'react-router-dom'
import { useAdminAppointments } from '../../api/endpoints/admin.js'
import { formatDayShort } from '../../lib/salonTime.js'
import { TODAY_COPY as C } from './adminCopy.js'
import { clock, shortName } from './adminTime.js'

const weekdayOf = (date) => new Date(`${date}T12:00:00Z`).getUTCDay()

// The Tomorrow line (F7B-I): how many are booked and who is first, or that the salon is closed, with a link
// to that day on Today.
export default function TomorrowLine({ date, hours, timezone }) {
  const id = useId()
  const list = useAdminAppointments({ from: date, to: date, status: 'confirmed', sort: 'start_asc', limit: 100 })
  const open = hours?.find((d) => d.weekday === weekdayOf(date))?.intervals?.length > 0
  const booked = list.data?.data ?? []
  let text = ''
  if (hours && list.data) {
    if (!open && booked.length === 0) text = C.tomorrowClosed
    else if (booked.length === 0) text = C.tomorrowNone
    else text = C.tomorrowBooked(booked.length, clock(booked[0].startAt, timezone), shortName(booked[0].client))
  }
  return (
    <section className="adm-panel tomorrow" aria-labelledby={id}>
      <div className="adm-panel-head">
        <h2 id={id}>{C.tomorrow}</h2>
        <Link className="adm-btn adm-btn--text" to={`/admin?date=${date}`}>
          {C.seeDay(formatDayShort(date))}
        </Link>
      </div>
      <p className="adm-panel-body adm-text">{text || <span className="today-bar today-bar--wide" aria-hidden="true" />}</p>
    </section>
  )
}

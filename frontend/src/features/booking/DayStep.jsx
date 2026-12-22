import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApi } from '../../api/ApiProvider.jsx'
import { prefetchMonth, useMonthAvailability } from '../../api/endpoints/availability.js'
import { useSalon } from '../../api/endpoints/salon.js'
import { messageFor } from '../../api/errors.js'
import { addMonthsClamped } from '../../lib/salonTime.js'
import InlineError from '../../ui/InlineError.jsx'
import { CAL_COPY, LEGEND, closedDaysSentence } from './calendarCopy.js'
import MonthCalendar from './MonthCalendar.jsx'
import { standbyUrl } from './selection.js'

const BOOKABLE = new Set(['available', 'limited'])

// Step 2: the month, its marks and what to do when nothing is open (09 §9.2–9.3).
export default function DayStep({ service, selected, today, lastDay, onSelect }) {
  const api = useApi()
  const queryClient = useQueryClient()
  const [focused, setFocused] = useState(selected ?? today)
  const month = focused.slice(0, 7)
  const lastMonth = lastDay.slice(0, 7)
  const monthQuery = useMonthAvailability({ serviceId: service.id, month })
  const salon = useSalon()

  const days = monthQuery.data ? Object.fromEntries(monthQuery.data.days.map((d) => [d.date, d.state])) : null
  const open = monthQuery.data ? monthQuery.data.days.filter((d) => BOOKABLE.has(d.state)).length : 0
  const nextMonthStart = `${addMonthsClamped(`${month}-01`, 1).slice(0, 7)}-01`
  const hasNext = nextMonthStart.slice(0, 7) <= lastMonth

  // The next month is fetched once, after this one has landed (10 §8)
  useEffect(() => {
    if (monthQuery.isSuccess && hasNext) prefetchMonth(queryClient, api, { serviceId: service.id, month: nextMonthStart.slice(0, 7) })
  }, [monthQuery.isSuccess, hasNext, queryClient, api, service.id, nextMonthStart])

  const closed = salon.data ? closedDaysSentence(salon.data.hours) : null

  return (
    <div className="day-step">
      <MonthCalendar
        focused={focused}
        onFocusChange={setFocused}
        days={days}
        today={today}
        lastDay={lastDay}
        selected={selected}
        onSelect={onSelect}
      />
      <p className="visually-hidden" role="status">
        {monthQuery.isPending ? CAL_COPY.checking(month) : monthQuery.data ? CAL_COPY.openDays(month, open) : ''}
      </p>
      {!hasNext ? <p className="app-meta">{CAL_COPY.horizon}</p> : null}
      {monthQuery.isError && !monthQuery.data ? (
        <InlineError
          message={messageFor(monthQuery.error)}
          requestId={monthQuery.error?.requestId}
          onRetry={() => monthQuery.refetch()}
          busy={monthQuery.isFetching}
        />
      ) : null}
      {monthQuery.data && open === 0 ? (
        <div className="app-callout cal-empty">
          <p className="app-body">{CAL_COPY.noOpenDays}</p>
          {hasNext ? (
            <button type="button" className="app-button app-button-outline" onClick={() => setFocused(nextMonthStart)}>
              {CAL_COPY.nextMonth}
            </button>
          ) : null}
          <Link className="app-link" to={standbyUrl(service.id)}>
            {CAL_COPY.standby}
          </Link>
        </div>
      ) : null}
      <ul className="cal-key" aria-label="Key">
        {LEGEND.map(([mark, label]) => (
          <li key={mark}>
            <i className={`cal-key-mark cal-key-${mark}`} aria-hidden="true" />
            {label}
          </li>
        ))}
      </ul>
      <p className="app-meta">{closed ? `${closed} ${CAL_COPY.confirmed}` : CAL_COPY.confirmed}</p>
    </div>
  )
}

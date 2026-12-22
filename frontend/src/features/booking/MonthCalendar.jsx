import { endOfMonth, parseDate, startOfMonth } from '@internationalized/date'
import { useEffect, useId, useRef, useState } from 'react'
import { Button, Calendar, CalendarCell, CalendarGrid, CalendarGridBody, CalendarGridHeader, CalendarHeaderCell, I18nProvider } from 'react-aria-components'
import { STATE_WORDS, formatMonth } from './calendarCopy.js'
import '../../css/booking/Calendar.css'

const BOOKABLE = new Set(['available', 'limited'])

// The APG month calendar (10 §11), wrapped so the rest of the flow passes plain 'YYYY-MM-DD' strings.
// Dates are CalendarDates built from those strings, never from a Date in the device's zone.
// `days` maps a date to its state, or is null while loading (nothing can be chosen then).
export default function MonthCalendar({ focused, onFocusChange, days, today, lastDay, selected, onSelect }) {
  const id = useId()
  const focusedDate = parseDate(focused)
  const month = focused.slice(0, 7)
  const stateOf = (date) => (days && date.slice(0, 7) === month ? days[date] : undefined)
  // Step D, idea 12: the day just chosen by pointer pops once (Calendar.css); keys never mark it
  const viaPointer = useRef(false)
  const [popped, setPopped] = useState(null)
  useEffect(() => {
    if (!popped) return undefined
    const done = setTimeout(() => setPopped(null), 400)
    return () => clearTimeout(done)
  }, [popped])

  return (
    <I18nProvider locale="en-GB">
      <div
        className="cal-wrap"
        onPointerDownCapture={() => {
          viaPointer.current = true
        }}
        onKeyDownCapture={() => {
          viaPointer.current = false
        }}
      >
        <Calendar
          className="cal"
          aria-label="Choose a day"
          firstDayOfWeek="mon"
          minValue={startOfMonth(parseDate(today))}
          maxValue={endOfMonth(parseDate(lastDay))}
          focusedValue={focusedDate}
          onFocusChange={(d) => onFocusChange(d.toString())}
          value={selected ? parseDate(selected) : null}
          onChange={(d) => {
            if (viaPointer.current) setPopped(d.toString())
            viaPointer.current = false
            onSelect(d.toString())
          }}
          isDateUnavailable={(d) => !BOOKABLE.has(stateOf(d.toString()))}
        >
          <div className="cal-bar">
            <Button slot="previous" className="cal-chev" aria-label="Previous month">
              ‹
            </Button>
            <h2 className="cal-month">{formatMonth(month)}</h2>
            <Button slot="next" className="cal-chev" aria-label="Next month">
              ›
            </Button>
          </div>
          <CalendarGrid className="cal-grid" weekdayStyle="short">
            <CalendarGridHeader>
              {(day) => <CalendarHeaderCell className="cal-dow">{day.slice(0, 2)}</CalendarHeaderCell>}
            </CalendarGridHeader>
            <CalendarGridBody>
              {(date) => {
                const iso = date.toString()
                const state = stateOf(iso)
                const word = STATE_WORDS[state]
                const descId = `${id}-${iso}`
                return (
                  <CalendarCell
                    date={date}
                    className={iso === popped ? 'cal-day cal-popped' : 'cal-day'}
                    data-state={state}
                    data-salon-today={iso === today ? '' : undefined}
                    // React Aria names the day itself; its state is the day button's description (FE-CAL-05).
                    // The ref is the table cell, so the attribute goes on the button inside it.
                    ref={(td) => {
                      const button = td?.firstElementChild
                      if (!button) return
                      if (word) button.setAttribute('aria-describedby', descId)
                      else button.removeAttribute('aria-describedby')
                    }}
                  >
                    {({ formattedDate }) => (
                      <>
                        <span className="cal-num">{formattedDate}</span>
                        {word ? (
                          <span id={descId} className="visually-hidden">
                            {word}
                          </span>
                        ) : null}
                      </>
                    )}
                  </CalendarCell>
                )
              }}
            </CalendarGridBody>
          </CalendarGrid>
        </Calendar>
      </div>
    </I18nProvider>
  )
}

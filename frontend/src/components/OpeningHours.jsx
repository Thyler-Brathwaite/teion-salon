import { useEffect, useRef, useState } from 'react'
import '../css/OpeningHours.css'
import { IMAGES } from '../content/images.js'
import { SITE } from '../seo/site.js'
import { useSalon } from '../api/endpoints/salon.js'
import { WEEKDAYS, formatInterval, openStatus, salonToday } from '../lib/salonTime.js'
import useNearScreen from '../lib/useNearScreen.js'
import useReveal from '../lib/useReveal.js'

// Monday first; the API numbers Sunday 0.
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]
const MAX_CLOSURES = 3

const dayFormatters = new Map()
// "Wed 4 Nov" in the salon's zone, never the device's.
function formatDay(instant, timezone) {
  let f = dayFormatters.get(timezone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: timezone, weekday: 'short', day: 'numeric', month: 'short' })
    dayFormatters.set(timezone, f)
  }
  const p = Object.fromEntries(f.formatToParts(instant).map((x) => [x.type, x.value]))
  return `${p.weekday} ${p.day} ${p.month}`
}

const clockFormatters = new Map()
// The salon wall clock of an instant: { time: '1:00', period: 'PM', midnight }
function clockOf(instant, timezone) {
  let f = clockFormatters.get(timezone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: timezone, hour: 'numeric', minute: '2-digit', hourCycle: 'h12' })
    clockFormatters.set(timezone, f)
  }
  const p = Object.fromEntries(f.formatToParts(instant).map((x) => [x.type, x.value]))
  return { time: `${p.hour}:${p.minute}`, period: p.dayPeriod.toUpperCase(), midnight: p.hour === '12' && p.minute === '00' && p.dayPeriod.toUpperCase() === 'AM' }
}

// '1:00 – 3:00 PM', or '11:00 AM – 1:00 PM' across noon (F7C1-L)
function hoursOf(start, end, timezone) {
  const a = clockOf(start, timezone)
  const b = clockOf(end, timezone)
  return a.period === b.period ? `${a.time} – ${b.time} ${b.period}` : `${a.time} ${a.period} – ${b.time} ${b.period}`
}

function upcomingClosures(closures, timezone, now) {
  return closures
    .map((c) => ({ start: Date.parse(c.startAt), end: Date.parse(c.endAt), label: (c.publicLabel ?? '').trim() }))
    .filter((c) => Number.isFinite(c.start) && Number.isFinite(c.end) && c.end > now)
    .sort((a, b) => a.start - b.start)
    .slice(0, MAX_CLOSURES)
    .map((c) => {
      const from = formatDay(c.start, timezone)
      const to = formatDay(c.end - 1, timezone) // the end instant is exclusive
      // Part of one day: its hours too (a whole day starts and ends at the salon's midnight)
      const partDay = from === to && !(clockOf(c.start, timezone).midnight && clockOf(c.end, timezone).midnight)
      const days = partDay ? `${from}, ${hoursOf(c.start, c.end, timezone)}` : from === to ? from : `${from} – ${to}`
      return { key: `${c.start}-${c.end}`, text: `${days}: ${c.label || 'Closed'}` }
    })
}

// Re-reads the clock once a minute while mounted. No network.
function useNow() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(id)
  }, [])
  return now
}

function Contact() {
  return (
    <div className="hours-contact">
      <h3 className="cond hours-contact-title gold-polish">Contact us</h3>
      <p>{SITE.addressLine}</p>
      <p>Plus code: <span className="hours-nowrap">{SITE.plusCode}</span></p>
      <p><span className="hours-nowrap">{SITE.phoneDisplay}</span></p>
      <div className="hours-actions">
        <a className="btn btn-primary" href={SITE.phoneHref}>Call us</a>
        <a className="btn btn-outline" href={SITE.mapUrl} target="_blank" rel="noopener">Get directions</a>
      </div>
    </div>
  )
}

export default function OpeningHours() {
  const { data: salon, isPending, isError } = useSalon()
  const now = useNow()
  const reveal = useReveal()
  // the photo waits until the section is near (F7.0, FE-PERF-03)
  const section = useRef(null)
  const near = useNearScreen(section)

  let status = null
  let week = null
  let closures = []
  if (salon) {
    const s = openStatus(salon, new Date(now))
    status = s.state === 'open' ? `${s.text} (Trinidad time)` : s.text
    const today = salonToday(new Date(now), salon.timezone).weekday
    week = WEEK_ORDER.map((weekday, index) => {
      const intervals = salon.hours.find((h) => h.weekday === weekday)?.intervals ?? []
      return { weekday, index, today: weekday === today, times: intervals.length ? intervals.map(formatInterval).join(', ') : 'Closed' }
    })
    closures = upcomingClosures(salon.closures ?? [], salon.timezone, now)
  } else if (isPending) {
    week = WEEK_ORDER.map((weekday) => ({ weekday, today: false, times: '' }))
  }

  return (
    <section
      ref={section}
      id="contact"
      data-field="black"
      className="hours"
      style={near ? { '--hours-bg': `url(${IMAGES.hoursBackground.src})` } : undefined}
    >
      <div className="hours-inner">
        <div className="hours-top">
          <p className="hours-kicker">Plan your next visit</p>
          <h2 className="cond hours-title">{"We're here when you need us"}</h2>
        </div>
        <div className="hours-info">
          <div className="hours-lead">
            <p>
              Ready for a fresh look? We're open throughout the week to help you look and feel your best. Check our
              hours, give us a call, and book your next visit.
            </p>
            {status && <p className="hours-status" role="status">{status}</p>}
            {isError && <p className="hours-note" role="status">Opening hours are unavailable right now. Call us to check.</p>}
          </div>
          <Contact />
        </div>
        {week && (
          <ul ref={reveal} data-moment="hours-today" className="hours-week" aria-label="Opening hours" aria-busy={isPending || undefined}>
            {week.map((d) => (
              <li
                key={d.weekday}
                className={`hours-day${d.times === 'Closed' ? ' is-closed' : ''}${d.today ? ' is-today' : ''}`}
                aria-current={d.today ? 'date' : undefined}
                style={d.today ? { '--today-index': d.index } : undefined}
              >
                {d.today && <span className="hours-tag">Today</span>}
                <span className={`cond hours-day-name${d.times === 'Closed' ? '' : ' gold-polish'}`}>{WEEKDAYS[d.weekday]}</span>
                <span className="hours-time">{d.times || ' '}</span>
              </li>
            ))}
          </ul>
        )}
        {closures.length > 0 && (
          <ul className="hours-closures" aria-label="Upcoming closures">
            {closures.map((c) => <li key={c.key}>{c.text}</li>)}
          </ul>
        )}
      </div>
    </section>
  )
}

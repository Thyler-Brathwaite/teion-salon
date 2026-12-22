import { useQueryClient } from '@tanstack/react-query'
import { useLayoutEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  useActiveHolds,
  useAdminAppointments,
  useAdminClients,
  useAdminSummary,
  useClosures,
  useFreed,
  useOpeningHours,
} from '../../api/endpoints/admin.js'
import PageTitle from '../../layout/PageTitle.jsx'
import { formatDayLong, formatDayShort, formatInterval, isRealDate, salonToday } from '../../lib/salonTime.js'
import { useMediaQuery } from '../../lib/useMediaQuery.js'
import ChairStrip from './ChairStrip.jsx'
import NeedsYou from './NeedsYou.jsx'
import TomorrowLine from './TomorrowLine.jsx'
import UpNext from './UpNext.jsx'
import { SHELL, TODAY_COPY as C } from './adminCopy.js'
import { TZ_FALLBACK, addDays, useNow } from './adminTime.js'
import { fromKeyboard, useBookSheet } from './bookSheetState.jsx'
import '../../css/admin/Today.css'

const weekdayOf = (date) => new Date(`${date}T12:00:00Z`).getUTCDay()

const dayPath = (target) => `/admin?date=${target}`
const plainClick = (e) => !(e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)

// The day arrows and Back to today (owner 2026-11-08: spam-clicking). A click can land after the address has
// moved on but before the page has drawn the new day (measured in the browser), so a link's own href may still
// name the day just left. Each click remembers where it sent the page, and the next click steps on from there
// while the page catches up. Once the page draws the last day sent to, or any day not on the way there (the nav's
// Today, the browser's Back), the memory is dropped and the day on screen counts again (final review).
// A modified click (new tab, new window) stays the browser's.
function useDaySteps(date, today) {
  const navigate = useNavigate()
  const sent = useRef(null)
  useLayoutEffect(() => {
    if (sent.current && (date === sent.current.to || !sent.current.onTheWay.includes(date))) sent.current = null
  }, [date])
  const from = () => (sent.current ? sent.current.to : date)
  const go = (e, target, path) => {
    if (!plainClick(e)) return
    e.preventDefault()
    sent.current = { to: target, onTheWay: [...(sent.current?.onTheWay ?? []), target] }
    navigate(path)
  }
  return {
    previous: (e) => {
      const target = addDays(from(), -1)
      go(e, target, dayPath(target))
    },
    next: (e) => {
      const target = addDays(from(), 1)
      go(e, target, dayPath(target))
    },
    today: (e) => go(e, today, '/admin'),
  }
}

function Freshness({ updatedAt, now }) {
  const queryClient = useQueryClient()
  const min = updatedAt ? Math.floor((now - updatedAt) / 60_000) : 0
  return (
    <p className="today-fresh adm-small adm-muted">
      <span>{min < 1 ? C.updatedNow : C.updatedAgo(min)}</span>
      <button type="button" className="adm-btn adm-btn--text" onClick={() => queryClient.invalidateQueries({ queryKey: ['admin'] })}>
        {C.refresh}
      </button>
    </p>
  )
}

// Today (spec §3, F7A-D..G): the header, Up next, the chair strip and Needs you. The day shown is ?date=
// (salon today by default); Needs you is always about now.
export default function TodayPage() {
  const timezone = TZ_FALLBACK
  const now = useNow()
  const wide = useMediaQuery('(min-width: 1024px)')
  const [params] = useSearchParams()
  const { openBook, landedId } = useBookSheet()
  const today = salonToday(new Date(now), timezone).date
  const date = isRealDate(params.get('date')) ? params.get('date') : today
  const isToday = date === today
  const steps = useDaySteps(date, today)

  const dayList = useAdminAppointments({ from: date, to: date, sort: 'start_asc', limit: 100 })
  const todayList = useAdminAppointments({ from: today, to: today, sort: 'start_asc', limit: 100 })
  const past = useAdminAppointments({ status: 'confirmed', to: addDays(today, -1), sort: 'start_desc', limit: 20 })
  const holds = useActiveHolds()
  const closures = useClosures(date, date)
  const hours = useOpeningHours()
  const pending = useAdminClients({ status: 'pending', limit: 5 })
  const freed = useFreed()
  // Public holidays with bookings, waiting for Teion (01 §3.50)
  const summary = useAdminSummary()

  const intervals = hours.data?.days.find((d) => d.weekday === weekdayOf(date))?.intervals ?? []
  let sub = ''
  if (hours.data) {
    if (intervals.length) sub = C.open(intervals.map(formatInterval).join(', '))
    else sub = isToday ? C.closedToday : C.closed
  }

  const dayAppointments = dayList.data?.data ?? []
  const todayAppointments = todayList.data?.data ?? []
  const outcome = [
    ...[...(past.data?.data ?? [])].sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt)),
    ...todayAppointments.filter((a) => a.status === 'confirmed' && Date.parse(a.startAt) <= now),
  ]
  const ready = hours.data && dayList.data && holds.data && closures.data
  // What sits under the strip waits for it once (phone and laptop): after the strip's lists have first answered (or
  // failed), it stays, through day steps and refetches, so Needs you can't vanish or blink (final review)
  const [stripSettled, setStripSettled] = useState(false)
  if (!stripSettled && [hours, dayList, holds, closures].every((q) => q.data || q.isError)) setStripSettled(true)

  const title = isToday ? C.todayTitle(formatDayShort(date)) : formatDayLong(date)
  const upNext = isToday ? <UpNext appointments={todayAppointments} now={now} timezone={timezone} loading={!todayList.data} /> : null
  const strip = ready ? (
    <ChairStrip
      date={date}
      isToday={isToday}
      hours={hours.data.days}
      appointments={dayAppointments}
      holds={holds.data.data}
      closures={closures.data.data}
      now={now}
      timezone={timezone}
      row={wide}
      landedId={landedId}
      freed={freed.data?.data ?? []}
    />
  ) : (
    <div className="adm-panel chair-placeholder" aria-hidden="true" />
  )
  const needs = <NeedsYou outcome={outcome} pending={pending.data?.data ?? []} freed={freed.data?.data ?? []} holidays={summary.data?.holidaysToDecide ?? []} timezone={timezone} />
  const tomorrowLine = isToday ? <TomorrowLine date={addDays(today, 1)} hours={hours.data?.days} timezone={timezone} /> : null

  return (
    <div className="adm-page today">
      <header className="adm-head today-head">
        <div>
          <PageTitle title={title}>{title}</PageTitle>
          <p className="adm-text adm-muted today-sub">{sub}</p>
          <Freshness updatedAt={dayList.dataUpdatedAt} now={now} />
        </div>
        <div className="adm-head-actions">
          {/* Always laid out, left of the arrows, so neither arrow moves when it appears (owner 2026-11-08, F7B-J);
              on today it keeps its space but is hidden from sight, screen readers and the tab order. */}
          <Link
            className="adm-btn adm-btn--text today-back"
            to="/admin"
            onClick={steps.today}
            data-back-to-today=""
            data-hidden={isToday ? 'true' : undefined}
            aria-hidden={isToday ? 'true' : undefined}
            tabIndex={isToday ? -1 : undefined}
          >
            {C.backToToday}
          </Link>
          <Link className="adm-btn" to={dayPath(addDays(date, -1))} onClick={steps.previous} aria-label={C.previous}>
            <span aria-hidden="true">‹</span>
          </Link>
          <Link className="adm-btn" to={dayPath(addDays(date, 1))} onClick={steps.next} aria-label={C.next}>
            <span aria-hidden="true">›</span>
          </Link>
          <button type="button" className="adm-btn adm-btn--primary" onClick={(e) => openBook({}, { instant: fromKeyboard(e) })}>
            <span aria-hidden="true">+ </span>
            {SHELL.book}
          </button>
        </div>
      </header>
      {wide ? (
        <>
          {strip}
          {/* The strip's placeholder is shorter than the real strip (and an empty day's is a line taller than a
              booked one), so the grid under it waits for its first answer too (FE-TODAY-CLS-03) */}
          {stripSettled ? (
            <div className={upNext ? 'today-grid' : 'today-grid today-grid--solo'}>
              {upNext ? (
                <div className="today-side">
                  {upNext}
                  {tomorrowLine}
                </div>
              ) : null}
              {needs}
            </div>
          ) : null}
        </>
      ) : (
        <>
          {upNext}
          {strip}
          {/* On a phone the strip's height depends on the day, so what sits under it waits for its first answer:
              content that arrives below the last thing on screen moves nothing (FE-TODAY-CLS-01) */}
          {stripSettled ? (
            <>
              {tomorrowLine}
              {needs}
            </>
          ) : null}
        </>
      )}
    </div>
  )
}

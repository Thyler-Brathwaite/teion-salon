import { useCallback, useMemo } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { horizonLastDay, salonToday } from '../../lib/salonTime.js'
import { useMediaQuery } from '../../lib/useMediaQuery.js'
import { SITE } from '../../seo/site.js'
import { parseSelection, stepFor, stepUrl } from './selection.js'

export const WIDE_QUERY = '(min-width: 768px)'

// Reads and writes the booking selection in the URL. "Today" is the salon's date on the device clock:
// a display hint only, since the server marks what is past (10 §11).
export function useBookingSelection() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const wide = useMediaQuery(WIDE_QUERY)
  const today = salonToday(new Date(), SITE.timezone).date
  const lastDay = horizonLastDay(today)
  const search = params.toString()
  const sel = useMemo(
    () => parseSelection(new URLSearchParams(search), { today, lastDay, timezone: SITE.timezone }),
    [search, today, lastDay],
  )
  const step = stepFor(sel, wide)

  const chooseDay = useCallback(
    // A chosen day opens the times (phone) or shows them beside the calendar (wide); any old time is dropped
    (date) => navigate(stepUrl({ ...sel, date, time: null }, 'time')),
    [navigate, sel],
  )
  // Replace, so Back doesn't walk through every chip (F4-C)
  // `flushSync` lets the chosen time's glide (step D) see the new choice inside its view transition
  const chooseTime = useCallback(
    (time, { flushSync = false } = {}) => navigate(stepUrl({ ...sel, time }, 'time'), { replace: true, flushSync }),
    [navigate, sel],
  )
  const continueToCheck = useCallback(() => navigate(stepUrl(sel, 'check')), [navigate, sel])
  const urlFor = useCallback((s) => stepUrl(sel, s), [sel])

  return { sel, step, wide, today, lastDay, chooseDay, chooseTime, continueToCheck, urlFor }
}

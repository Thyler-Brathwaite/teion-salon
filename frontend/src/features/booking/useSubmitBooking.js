import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'react-toastify'
import { useApi } from '../../api/ApiProvider.jsx'
import { fetchUpcomingConfirmed, useBookAppointment } from '../../api/endpoints/appointments.js'
import { messageFor } from '../../api/errors.js'
import { fieldErrorsFrom } from '../../api/fieldErrors.js'
import { queryKeys } from '../../api/queryKeys.js'
import { hashText, intentKey, keepsKey, settleIntent } from '../../lib/idempotency.js'
import { formatDayShort } from '../../lib/salonTime.js'
import { singleLine } from '../../lib/singleLine.js'
import { stepUrl } from './selection.js'
import { SUBMIT_COPY } from './submitCopy.js'
import { submitWithRetries } from '../../lib/submitWithRetries.js'
import { clearUnknown, findBooked, readUnknown, rememberUnknown } from './unknownOutcome.js'

// Refusals about the time itself: back to the times, service and day kept (F4-K)
const SLOT_CODES = new Set(['SLOT_IN_PAST', 'SLOT_MISALIGNED', 'OUTSIDE_OPENING_HOURS', 'OUTSIDE_BOOKING_HORIZON', 'INSUFFICIENT_NOTICE'])
// Refusals about the client: /me is asked again and the gate shows the status screen (F4-J)
const ELIGIBILITY_CODES = new Set(['CLIENT_NOT_APPROVED', 'NEW_CLIENT_WINDOW_CLOSED', 'LIMIT_REACHED'])

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const retryable = (e) => e?.status === 0 || e?.status >= 500 || e?.code === 'REQUEST_IN_PROGRESS'

// Books the selection: one key per intent (F4-I), one request at a time, the 10 §6.4 retries,
// then each refusal turned into its recovery (10 §7).
export function useSubmitBooking({ service, date, startAt }) {
  const serviceId = service?.id
  const mutation = useBookAppointment()
  const api = useApi()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const running = useRef(false)
  // Set once a booking succeeds: the page is leaving, and a late second click must never book again
  // (its key is already settled, so it would make a second appointment).
  const booked = useRef(false)
  const [pending, setPending] = useState(false)
  const [status, setStatus] = useState('idle')
  const [error, setError] = useState(null)
  const [noteError, setNoteError] = useState(null)
  const [retryIn, setRetryIn] = useState(null)
  const [retryUntil, setRetryUntil] = useState(null)
  // The earlier attempt the check found had gone through (F5-Q)
  const [alreadyBooked, setAlreadyBooked] = useState(null)

  // The 429 countdown to a fixed deadline; the button stays disabled until it ends, and nothing is
  // retried meanwhile (FE-ERR-01). One interval, so a slow render never stretches the wait.
  useEffect(() => {
    if (!retryUntil) return undefined
    const tick = () => {
      const left = Math.ceil((retryUntil - Date.now()) / 1000)
      if (left > 0) setRetryIn(left)
      else {
        setRetryIn(null)
        setRetryUntil(null)
      }
    }
    tick()
    const id = setInterval(tick, 250)
    return () => clearInterval(id)
  }, [retryUntil])

  const recover = useCallback(
    (e) => {
      const code = e?.code
      const timesUrl = stepUrl({ serviceId: serviceId, date }, 'time')
      if (code === 'SLOT_UNAVAILABLE') {
        queryClient.invalidateQueries({ queryKey: queryKeys.availability })
        toast(SUBMIT_COPY.takenToast)
        navigate(timesUrl, { state: { conflict: { taken: startAt, message: SUBMIT_COPY.taken(formatDayShort(date)) } } })
      } else if (e?.status === 422 && SLOT_CODES.has(code)) {
        queryClient.invalidateQueries({ queryKey: queryKeys.availability })
        navigate(timesUrl, { state: { conflict: { message: messageFor(e), call: code === 'INSUFFICIENT_NOTICE' } } })
      } else if (e?.status === 422 && code === 'SERVICE_UNAVAILABLE') {
        queryClient.invalidateQueries({ queryKey: ['services'] })
        navigate('/book', { state: { notice: messageFor(e) } })
      } else if (code === 'CONSULTATION_REQUIRED') {
        // The server knows the service starts with a consultation: show its consultation screen (FE-CNS-09)
        queryClient.invalidateQueries({ queryKey: ['services'] })
        navigate(`/book?service=${encodeURIComponent(serviceId)}`, { state: { consultRequired: messageFor(e) } })
      } else if (ELIGIBILITY_CODES.has(code)) {
        setError({ message: messageFor(e) })
        queryClient.invalidateQueries({ queryKey: queryKeys.me, exact: true })
      } else if (code === 'VALIDATION_FAILED' && fieldErrorsFrom(e).notes) {
        setNoteError(fieldErrorsFrom(e).notes)
      } else if (e?.status === 429) {
        // No Retry-After: assume a minute (Review Focus 4)
        setRetryUntil(Date.now() + (e.retryAfter ?? 60) * 1000)
      } else {
        setError({ message: messageFor(e), requestId: e?.requestId, retryable: retryable(e) })
      }
    },
    [serviceId, date, startAt, navigate, queryClient],
  )

  const book = useCallback(
    async (rawNotes = '', extra = {}) => {
      if (running.current || booked.current || retryIn) return
      running.current = true
      setPending(true)
      setError(null)
      setNoteError(null)
      const notes = singleLine(rawNotes)
      // Pricing part 1: the hair answers and what a consultation is for (answersBody)
      const body = { serviceId: serviceId, startAt, ...(notes ? { notes } : {}), ...(extra.body ?? {}) }
      // A changed note or answer is a changed body, so a new intent and a new key (FE-CNS-05, FE-HAIR-02)
      // With no answers the intent is as before, so a key kept from before this change is still found
      const answered = extra.intent && extra.intent !== '-' ? `:${hashText(extra.intent)}` : ''
      const intent = `book:${serviceId}:${startAt}:${notes ? hashText(notes) : '-'}${answered}`
      // An earlier attempt may have been saved without its answer reaching us. Before booking anything
      // else, look for it among the upcoming appointments (F5-Q). The same intent again needs no check:
      // its key makes a repeat safe.
      const earlier = readUnknown()
      if (earlier && earlier.intent !== intent) {
        let upcoming
        try {
          upcoming = await fetchUpcomingConfirmed(api)
        } catch {
          setError({ message: SUBMIT_COPY.checkFailed, retryable: true })
          running.current = false
          setPending(false)
          return
        }
        clearUnknown()
        const found = findBooked(upcoming, earlier)
        if (found) {
          booked.current = true
          queryClient.setQueryData(queryKeys.myAppointment(found.id), found)
          queryClient.invalidateQueries({ queryKey: queryKeys.availability })
          queryClient.invalidateQueries({ queryKey: queryKeys.me, exact: true })
          setAlreadyBooked(found)
          running.current = false
          setPending(false)
          return
        }
      }
      try {
        const appointment = await submitWithRetries(() => mutation.mutateAsync({ body, idempotencyKey: intentKey(intent) }), {
          wait: sleep,
          onStatus: setStatus,
        })
        booked.current = true
        settleIntent(intent, null)
        if (readUnknown()?.intent === intent) clearUnknown()
        toast(SUBMIT_COPY.bookedToast)
        navigate(`/book/booked/${encodeURIComponent(appointment.id)}`, { replace: true })
      } catch (e) {
        settleIntent(intent, e)
        // Unknown: remember it for the check. A definite answer for the remembered attempt forgets it.
        if (keepsKey(e)) rememberUnknown({ serviceId, startAt, intent })
        else if (readUnknown()?.intent === intent) clearUnknown()
        recover(e)
      } finally {
        running.current = false
        setPending(false)
        setStatus('idle')
      }
    },
    [serviceId, startAt, retryIn, mutation, navigate, recover, api, queryClient],
  )

  return { book, pending, status, error, noteError, retryIn, alreadyBooked }
}

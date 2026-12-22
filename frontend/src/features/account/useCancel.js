import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useRef, useState } from 'react'
import { toast } from 'react-toastify'
import { useCancelAppointment } from '../../api/endpoints/appointments.js'
import { messageFor } from '../../api/errors.js'
import { queryKeys } from '../../api/queryKeys.js'
import { hashText, intentKey, settleIntent } from '../../lib/idempotency.js'
import { singleLine } from '../../lib/singleLine.js'
import { submitWithRetries } from '../../lib/submitWithRetries.js'
import { COPY } from './accountCopy.js'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const retryable = (e) => e?.status === 0 || e?.status >= 500 || e?.code === 'REQUEST_IN_PROGRESS'

// Cancels one appointment (F5-J, F5-K): one key per intent (the reason is part of the body, so a new
// reason is a new key), one request at a time, the F4 retry schedule, then each refusal turned into
// what the dialog shows. `outcome` is null, { kind: 'window-closed', phone }, { kind: 'already' } or
// { kind: 'not-found' }.
export function useCancel(id) {
  const mutation = useCancelAppointment()
  const queryClient = useQueryClient()
  const running = useRef(false)
  // Once cancelled, a late second click must never send again
  const done = useRef(false)
  const [pending, setPending] = useState(false)
  const [outcome, setOutcome] = useState(null)
  const [error, setError] = useState(null)

  const refresh = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ['me'] }),
    [queryClient],
  )

  const recover = useCallback(
    async (e) => {
      if (e?.code === 'CANCELLATION_WINDOW_CLOSED') {
        setOutcome({ kind: 'window-closed', phone: e.details?.phone ?? null })
        refresh()
      } else if (e?.code === 'INVALID_STATE_TRANSITION') {
        await queryClient.invalidateQueries({ queryKey: queryKeys.myAppointment(id) })
        setOutcome({ kind: 'already' })
        refresh()
      } else if (e?.status === 404) {
        setOutcome({ kind: 'not-found' })
      } else {
        setError({ message: messageFor(e), requestId: e?.requestId, retryable: retryable(e) })
      }
    },
    [id, queryClient, refresh],
  )

  const cancel = useCallback(
    async (rawReason = '') => {
      if (running.current || done.current) return null
      running.current = true
      setPending(true)
      setError(null)
      const reason = singleLine(rawReason)
      const body = reason ? { reason } : {}
      const intent = `cancel:${id}:${reason ? hashText(reason) : '-'}`
      try {
        const appointment = await submitWithRetries(() => mutation.mutateAsync({ id, body, idempotencyKey: intentKey(intent) }), { wait: sleep })
        done.current = true
        settleIntent(intent, null)
        toast(COPY.cancelledToast)
        return appointment
      } catch (e) {
        settleIntent(intent, e)
        await recover(e)
        return null
      } finally {
        running.current = false
        setPending(false)
      }
    },
    [id, mutation, recover],
  )

  const reset = useCallback(() => {
    setOutcome(null)
    setError(null)
  }, [])

  return { cancel, pending, outcome, error, reset }
}

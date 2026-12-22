import { useState } from 'react'
import { useCreateHold } from '../../api/endpoints/admin.js'
import { messageFor } from '../../api/errors.js'
import { intentKey, settleIntent } from '../../lib/idempotency.js'
import { useAnnounce } from './Announcer.jsx'
import { HOLD_COPY as C } from './adminCopy.js'
import { clock } from './adminTime.js'

// "Hold while I call" (F7B-H, F7B-K, F7B-L; FE-ADM-17): one keyed POST /admin/holds per time and service,
// reused if the answer was lost. Whether a hold may be offered is the server's call (canHold).
export function useHoldAction() {
  const create = useCreateHold()
  const announce = useAnnounce()
  const [state, setState] = useState({ busy: false, error: '', hold: null })

  async function hold({ serviceId, startAt, standbyEntryId }) {
    const intent = `admin-hold:${serviceId}:${startAt}:${standbyEntryId ?? ''}`
    const body = { serviceId, startAt, ...(standbyEntryId ? { standbyEntryId } : {}) }
    setState({ busy: true, error: '', hold: null })
    try {
      const { hold: made } = await create.mutateAsync({ body, idempotencyKey: intentKey(intent) })
      settleIntent(intent, null)
      setState({ busy: false, error: '', hold: made })
      announce(C.heldUntil(clock(made.expiresAt)))
      return made
    } catch (e) {
      settleIntent(intent, e)
      setState({ busy: false, error: messageFor(e, 'admin'), hold: null })
      return null
    }
  }

  const clear = () => setState({ busy: false, error: '', hold: null })
  return { busy: state.busy, error: state.error, made: state.hold, hold, clear }
}

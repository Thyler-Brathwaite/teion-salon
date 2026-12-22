import { useIsFetching, useIsMutating } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import '../css/layout/ConnectionNotice.css'

const OFFLINE = "You're offline. Changes won't be saved until you're back online."
const WAKING = 'Waking up the booking system…'
const SLOW_AFTER_MS = 3000

function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine !== false)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  return online
}

// The whole app's two connection notices (09 §13, F4-M): offline, and a slow first answer while
// Render's free tier wakes the server (anything still loading after 3 s without a break).
export default function ConnectionNotice() {
  const online = useOnline()
  const busy = useIsFetching() + useIsMutating() > 0
  const [slow, setSlow] = useState(false)

  // Each busy spell starts its own 3 s timer; when everything has answered the spell ends and the notice goes
  useEffect(() => {
    if (!busy) return undefined
    const id = setTimeout(() => setSlow(true), SLOW_AFTER_MS)
    return () => {
      clearTimeout(id)
      setSlow(false)
    }
  }, [busy])

  const text = !online ? OFFLINE : slow ? WAKING : null
  return (
    <div className="connection-notice" role="status" data-shown={text ? '' : undefined}>
      {text}
    </div>
  )
}

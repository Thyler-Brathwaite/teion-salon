// oxlint-disable react/only-export-components -- the hook belongs beside its provider
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { useSession } from '../auth/session.jsx'
import { createApiClient } from './client.js'

const ApiContext = createContext(null)

export function ApiProvider({ children, onSignedOut }) {
  const { getToken } = useSession()
  // Built once; the refs hold the latest getToken and handler, so the client never needs rebuilding.
  const latest = useRef({ getToken, onSignedOut })
  useEffect(() => {
    latest.current = { getToken, onSignedOut }
  })
  const [client] = useState(() =>
    createApiClient({
      baseUrl: import.meta.env.VITE_API_URL,
      getToken: (opts) => latest.current.getToken(opts),
      onSignedOut: (error) => latest.current.onSignedOut?.(error),
    }),
  )
  return <ApiContext.Provider value={client}>{children}</ApiContext.Provider>
}

export function useApi() {
  const client = useContext(ApiContext)
  if (!client) throw new Error('useApi must be used inside ApiProvider')
  return client
}

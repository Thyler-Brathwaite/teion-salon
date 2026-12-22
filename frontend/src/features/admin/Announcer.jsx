// oxlint-disable react/only-export-components -- the hook belongs beside its provider
import { createContext, useCallback, useContext, useState } from 'react'

const AnnounceContext = createContext(() => {})

// One polite live region for the dashboard: "Booked Shani P. at 11:00 AM", "Marked completed" (F7A-N).
export function AnnounceProvider({ children }) {
  const [message, setMessage] = useState({ text: '', n: 0 })
  const announce = useCallback((text) => setMessage((m) => ({ text, n: m.n + 1 })), [])
  return (
    <AnnounceContext.Provider value={announce}>
      {children}
      <div className="visually-hidden" aria-live="polite" aria-atomic="true">
        {/* The key makes a repeated message a new node, so it is read again */}
        <span key={message.n}>{message.text}</span>
      </div>
    </AnnounceContext.Provider>
  )
}

export const useAnnounce = () => useContext(AnnounceContext)

import { QueryClientProvider } from '@tanstack/react-query'
import { MotionConfig } from 'motion/react'
import { useEffect, useMemo, useRef } from 'react'
import { ApiProvider } from './api/ApiProvider.jsx'
import { endSession } from './auth/endSession.js'
import { SessionProvider, useSession } from './auth/session.jsx'
import { createSessionExpiryHandler } from './auth/sessionExpiry.js'

function Inner({ router, queryClient, children }) {
  const { signOut } = useSession()
  const signOutRef = useRef(signOut)
  useEffect(() => {
    signOutRef.current = signOut
  })
  const onSignedOut = useMemo(
    () =>
      createSessionExpiryHandler({
        endSession: () => endSession({ signOut: () => signOutRef.current(), queryClient }),
        navigate: router.navigate,
        getLocation: () => router.state.location,
      }),
    [router, queryClient],
  )
  return (
    <QueryClientProvider client={queryClient}>
      <ApiProvider onSignedOut={onSignedOut}>
        <MotionConfig reducedMotion="user">{children}</MotionConfig>
      </ApiProvider>
    </QueryClientProvider>
  )
}

export default function AppProviders({ router, queryClient, children }) {
  return (
    <SessionProvider navigate={router.navigate}>
      <Inner router={router} queryClient={queryClient}>
        {children}
      </Inner>
    </SessionProvider>
  )
}

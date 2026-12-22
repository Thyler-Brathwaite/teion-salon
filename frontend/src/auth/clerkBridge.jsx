// The only file that imports Clerk, loaded in its own chunk by clerkLazy.jsx (F6, 10 §12). It reports Clerk's
// session up to the adapter and renders Clerk's forms into the places the pages left for them.
import { ClerkProvider, SignIn, SignUp, useAuth, useClerk, useUser } from '@clerk/react'
import { useEffect, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import { clerkAppearance } from './clerkAppearance.js'

function Reporter({ onSession }) {
  const { isLoaded, isSignedIn, userId, getToken, signOut } = useAuth()
  const { user } = useUser()
  const clerk = useClerk()
  // Clerk may hand out new function objects on each render; the session keeps stable ones that call the latest
  const latest = useRef(null)
  useEffect(() => {
    latest.current = { getToken, signOut, clerk }
  })
  const actions = useMemo(
    () => ({
      getToken: (options) => latest.current.getToken(options),
      signOut: (...args) => latest.current.signOut(...args),
      // Email, password and deleting the account live in Clerk's own screen (F3-L)
      openAccountSettings: () => latest.current.clerk.openUserProfile(),
    }),
    [],
  )
  const firstName = user?.firstName ?? null
  const lastName = user?.lastName ?? null
  const hasUser = Boolean(user)
  useEffect(() => {
    onSession({
      isLoaded: Boolean(isLoaded),
      isSignedIn: Boolean(isSignedIn),
      userId: userId ?? null,
      // The name Clerk holds, used only to prefill forms; the client record is the authority
      profile: hasUser ? { firstName, lastName } : null,
      ...actions,
    })
  }, [isLoaded, isSignedIn, userId, hasUser, firstName, lastName, actions, onSession])
  return null
}

export function ClerkBridge({ navigate, onSession, forms }) {
  return (
    <ClerkProvider
      publishableKey={import.meta.env.VITE_CLERK_PUBLISHABLE_KEY}
      signInUrl="/sign-in"
      signUpUrl="/sign-up"
      afterSignOutUrl="/"
      routerPush={(to) => navigate(to)}
      routerReplace={(to) => navigate(to, { replace: true })}
      appearance={clerkAppearance}
    >
      <Reporter onSession={onSession} />
      {Object.entries(forms).map(([id, form]) =>
        createPortal(
          form.kind === 'sign-in' ? (
            <SignIn routing="path" path="/sign-in" signUpUrl="/sign-up" forceRedirectUrl={form.redirectUrl} />
          ) : (
            <SignUp routing="path" path="/sign-up" signInUrl="/sign-in" forceRedirectUrl={form.redirectUrl} />
          ),
          form.node,
          id,
        ),
      )}
    </ClerkProvider>
  )
}

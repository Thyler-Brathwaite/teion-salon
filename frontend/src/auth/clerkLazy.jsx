// oxlint-disable react/only-export-components -- an adapter module: provider, hook and forms together
// The session adapter's real implementation (session.jsx re-exports it; tests swap session.jsx for the fake).
// F6 (10 §12): Clerk's SDK is the biggest library the site has, and most visitors never sign in, so it loads
// in its own chunk (clerkBridge.jsx, the only file that imports Clerk). F7.0 (F70-D): it loads only when asked
// for: by a guard or a sign-in/up form (useWakeSession), by a touch, hover or focus on a link to /book,
// /sign-in or /sign-up, or at once when the "was signed in" hint is set (signedInHint.js). Until then the
// session reads "not loaded yet" (isIdle while nothing has asked), which every guard already waits on. The app is never wrapped in Clerk's
// provider, so it never remounts when Clerk arrives: the bridge reports the session up through a context, and
// renders Clerk's sign-in and sign-up forms into the places the pages leave for them.
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useState } from 'react'
import { readSignedInHint, writeSignedInHint } from './signedInHint.js'

const NOT_LOADED = Object.freeze({
  isLoaded: false,
  // nothing has asked for Clerk yet
  isIdle: true,
  // Clerk is loading because this browser was signed in last time: the header shows neither Sign in nor
  // Account until Clerk answers (F70-F). Any other load keeps the visitor shown as signed out meanwhile, so
  // the Sign in link being touched, hovered or focused stays where it is (final review, Important 1).
  isHinted: false,
  isSignedIn: false,
  userId: null,
  getToken: async () => null,
  signOut: async () => {},
  profile: null,
  openAccountSettings: () => {},
})

// Asked for, still loading; and the same, started by the hint
const LOADING = Object.freeze({ ...NOT_LOADED, isIdle: false })
const LOADING_HINTED = Object.freeze({ ...LOADING, isHinted: true })

const SessionContext = createContext(NOT_LOADED)
const FormsContext = createContext(null)
const WakeContext = createContext(() => {})

const INTENTS = ['pointerover', 'touchstart', 'focusin']

// A link whose page needs Clerk: /book…, /sign-in…, /sign-up…, on this site only
export function isWakeLink(href) {
  let url
  try {
    url = new URL(href, window.location.origin)
  } catch {
    return false
  }
  if (url.origin !== window.location.origin) return false
  return ['/book', '/sign-in', '/sign-up'].some((p) => url.pathname === p || url.pathname.startsWith(p + '/'))
}

const loadClerk = () => import('./clerkBridge.jsx')

const reloadPage = () => window.location.reload()

export function SessionProvider({ children, navigate, load = loadClerk, reload = reloadPage }) {
  const [session, setSession] = useState(NOT_LOADED)
  const [hinted] = useState(readSignedInHint)
  const [woken, setWoken] = useState(hinted)
  const [failed, setFailed] = useState(false)
  const [Bridge, setBridge] = useState(null)
  const [forms, setForms] = useState({})
  const wake = useCallback(() => setWoken(true), [])

  // A touch, hover or keyboard focus on a link that needs Clerk starts it early (F70-D)
  useEffect(() => {
    if (woken) return undefined
    const onIntent = (event) => {
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null
      if (link && isWakeLink(link.getAttribute('href'))) setWoken(true)
    }
    const options = { capture: true, passive: true }
    for (const type of INTENTS) document.addEventListener(type, onIntent, options)
    return () => {
      for (const type of INTENTS) document.removeEventListener(type, onIntent, options)
    }
  }, [woken])

  // Every answer from Clerk keeps the hint up to date: signed in writes it, signed out removes it (F70-E)
  const report = useCallback((next) => {
    if (next.isLoaded) writeSignedInHint(next.isSignedIn)
    setSession({ ...next, isIdle: false })
  }, [])

  useEffect(() => {
    if (!woken) return undefined
    let live = true
    load().then(
      (module) => live && setBridge(() => module.ClerkBridge),
      // Without Clerk nobody can be signed in: the guards send people to sign in, where the form's place says
      // what happened and offers Reload (a tab left open across a deploy, or no connection)
      () => {
        if (!live) return
        setFailed(true)
        setSession({ ...LOADING, isLoaded: true })
      },
    )
    return () => {
      live = false
    }
  }, [woken, load])

  const registry = useMemo(
    () => ({
      failed,
      reload,
      put: (id, form) => setForms((all) => ({ ...all, [id]: form })),
      drop: (id) =>
        setForms((all) => {
          const rest = { ...all }
          delete rest[id]
          return rest
        }),
    }),
    [failed, reload],
  )

  return (
    <SessionContext.Provider value={session !== NOT_LOADED || !woken ? session : hinted ? LOADING_HINTED : LOADING}>
      <WakeContext.Provider value={wake}>
        <FormsContext.Provider value={registry}>{children}</FormsContext.Provider>
      </WakeContext.Provider>
      {Bridge ? <Bridge navigate={navigate} onSession={report} forms={forms} /> : null}
    </SessionContext.Provider>
  )
}

export function useSession() {
  return useContext(SessionContext)
}

// Asks for Clerk (once; later calls do nothing). The guards and the sign-in/up forms call it (F70-D).
export function useWakeSession() {
  return useContext(WakeContext)
}

// A place for one of Clerk's forms; the bridge renders the form into it once Clerk has loaded
function FormSlot({ kind, redirectUrl }) {
  const id = useId()
  const registry = useContext(FormsContext)
  const wake = useContext(WakeContext)
  const [node, setNode] = useState(null)
  useEffect(() => {
    wake()
  }, [wake])
  const put = registry?.put
  const drop = registry?.drop
  useEffect(() => {
    if (!node || !put) return undefined
    put(id, { kind, redirectUrl, node })
    return () => drop(id)
  }, [id, kind, redirectUrl, node, put, drop])
  if (registry?.failed) {
    return (
      <div className="app-callout" role="alert">
        <p className="app-body">{"We couldn't load sign-in. Check your connection, then reload the page."}</p>
        <button type="button" className="app-button" onClick={registry.reload}>
          Reload
        </button>
      </div>
    )
  }
  return <div ref={setNode} className="auth-form-slot" />
}

export function SignInForm({ redirectUrl }) {
  return <FormSlot kind="sign-in" redirectUrl={redirectUrl} />
}

export function SignUpForm({ redirectUrl }) {
  return <FormSlot kind="sign-up" redirectUrl={redirectUrl} />
}

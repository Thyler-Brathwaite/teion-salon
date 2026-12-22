// oxlint-disable react/only-export-components -- a test double, not a component module
import { useSyncExternalStore } from 'react'
import { useNavigate } from 'react-router-dom'

// Same exports as src/auth/session.jsx. The marker lets the bundle check prove the fake never ships.
export const FAKE_SESSION_MARKER = 'TEION_FAKE_SESSION_DO_NOT_SHIP'

const DEFAULTS = { isLoaded: true, isIdle: false, isHinted: false, user: null, token: 'token-1', freshToken: 'token-2' }

function initialUser() {
  if (import.meta.env.MODE !== 'e2e') return null
  try {
    return JSON.parse(localStorage.getItem('teion:test-user') ?? 'null')
  } catch {
    return null
  }
}

let state = { ...DEFAULTS, user: initialUser() }
const listeners = new Set()
const emit = () => listeners.forEach((l) => l())
const subscribe = (l) => {
  listeners.add(l)
  return () => listeners.delete(l)
}
const getState = () => state

// Records what the code under test asked of the session.
export const testSession = { getTokenCalls: [], signOutCalls: 0, accountSettingsOpened: 0, wakeCalls: 0 }

// No arguments: back to the defaults, with the call records zeroed.
export function setTestSession(options) {
  testSession.getTokenCalls = []
  testSession.signOutCalls = 0
  testSession.accountSettingsOpened = 0
  testSession.wakeCalls = 0
  state = { ...DEFAULTS, user: initialUser(), ...options }
  emit()
}

function signInAs(user) {
  state = { ...state, user }
  emit()
}

async function getToken(opts) {
  testSession.getTokenCalls.push(opts)
  if (!state.user) return null
  return opts?.skipCache ? state.freshToken : state.token
}

async function signOut() {
  testSession.signOutCalls += 1
  signInAs(null)
}

function openAccountSettings() {
  testSession.accountSettingsOpened += 1
}

export function SessionProvider({ children }) {
  // `navigate` is accepted and ignored: the fake never leaves the page by itself.
  return <div data-session={FAKE_SESSION_MARKER} style={{ display: 'contents' }}>{children}</div>
}

export function useSession() {
  const { isLoaded, isIdle, isHinted, user } = useSyncExternalStore(subscribe, getState)
  const profile = user ? { firstName: user.firstName ?? null, lastName: user.lastName ?? null } : null
  return { isLoaded, isIdle, isHinted, isSignedIn: Boolean(user), userId: user?.id ?? null, getToken, signOut, profile, openAccountSettings }
}

// Records that something asked for the session (the real one loads Clerk then, F7.0)
function wakeSession() {
  testSession.wakeCalls += 1
}

export function useWakeSession() {
  return wakeSession
}

function FakeForm({ redirectUrl = '/' }) {
  const navigate = useNavigate()
  return (
    <button
      type="button"
      onClick={() => {
        signInAs({ id: 'user_ret' })
        navigate(redirectUrl)
      }}
    >
      Continue as test user
    </button>
  )
}

export const SignInForm = FakeForm
export const SignUpForm = FakeForm

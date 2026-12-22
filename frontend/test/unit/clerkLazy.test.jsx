// F6 (10 §12): Clerk's SDK loads in its own chunk after the page has started, so the home page's entry JS stays
// in budget. The session adapter answers "not loaded yet" until then, never remounts the app when Clerk
// arrives, and still renders Clerk's own sign-in and sign-up forms where the page puts them.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useEffect } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const clerk = vi.hoisted(() => ({
  auth: { isLoaded: true, isSignedIn: true, userId: 'user_1', getToken: vi.fn(async () => 'tok'), signOut: vi.fn() },
  user: { firstName: 'Shani', lastName: 'Persad' },
  openUserProfile: vi.fn(),
  providerProps: null,
}))

vi.mock('@clerk/react', () => ({
  ClerkProvider: ({ children, ...props }) => {
    clerk.providerProps = props
    return children
  },
  useAuth: () => clerk.auth,
  useUser: () => ({ user: clerk.user }),
  useClerk: () => ({ openUserProfile: clerk.openUserProfile }),
  SignIn: (props) => <div data-testid="clerk-sign-in" data-redirect={props.forceRedirectUrl} />,
  SignUp: (props) => <div data-testid="clerk-sign-up" data-redirect={props.forceRedirectUrl} />,
}))

const { SessionProvider, useSession, useWakeSession, isWakeLink, SignInForm, SignUpForm } = await import('../../src/auth/clerkLazy.jsx')
const { HINT_KEY, readSignedInHint } = await import('../../src/auth/signedInHint.js')
const { endSession } = await import('../../src/auth/endSession.js')

// Asks for Clerk once, as a guard does (F7.0)
function Waker() {
  const wake = useWakeSession()
  useEffect(() => {
    wake()
  }, [wake])
  return null
}

const probe = { seen: null }
let mounts
function Probe() {
  probe.seen = useSession()
  useEffect(() => {
    mounts += 1
  }, [])
  return <p>app</p>
}

beforeEach(() => {
  probe.seen = null
  mounts = 0
  clerk.providerProps = null
  clerk.auth = { ...clerk.auth, isSignedIn: true, userId: 'user_1' }
  localStorage.clear()
})

describe('the lazy Clerk session', () => {
  it('renders the app at once, not loaded and signed out, with no token', async () => {
    let resolve
    const loader = () => new Promise((r) => (resolve = r))
    render(
      <SessionProvider navigate={vi.fn()} load={loader}>
        <Probe />
        <Waker />
      </SessionProvider>,
    )
    expect(screen.getByText('app')).toBeInTheDocument()
    expect(probe.seen).toMatchObject({ isLoaded: false, isSignedIn: false, userId: null, profile: null })
    expect(await probe.seen.getToken()).toBeNull()
    await act(async () => resolve(await import('../../src/auth/clerkBridge.jsx')))
  })

  it('once Clerk arrives, it is signed in, with the name, the token and the actions, and the app never remounts', async () => {
    const navigate = vi.fn()
    render(
      <SessionProvider navigate={navigate}>
        <Probe />
        <Waker />
      </SessionProvider>,
    )
    await waitFor(() => expect(probe.seen.isLoaded).toBe(true))
    expect(probe.seen).toMatchObject({ isSignedIn: true, userId: 'user_1', profile: { firstName: 'Shani', lastName: 'Persad' } })
    expect(await probe.seen.getToken({ skipCache: true })).toBe('tok')
    expect(clerk.auth.getToken).toHaveBeenCalledWith({ skipCache: true })
    probe.seen.openAccountSettings()
    expect(clerk.openUserProfile).toHaveBeenCalled()
    expect(mounts).toBe(1)
    // Clerk's router hooks go through the app's navigate
    clerk.providerProps.routerPush('/book')
    clerk.providerProps.routerReplace('/account')
    expect(navigate.mock.calls).toEqual([['/book'], ['/account', { replace: true }]])
    expect(clerk.providerProps).toMatchObject({ signInUrl: '/sign-in', signUpUrl: '/sign-up', afterSignOutUrl: '/' })
  })

  it('the sign-in and sign-up forms appear where the page puts them, with their redirect', async () => {
    render(
      <SessionProvider navigate={vi.fn()}>
        <main>
          <section data-testid="in">
            <SignInForm redirectUrl="/book" />
          </section>
          <section data-testid="up">
            <SignUpForm redirectUrl="/apply" />
          </section>
        </main>
      </SessionProvider>,
    )
    const signIn = await screen.findByTestId('clerk-sign-in')
    expect(screen.getByTestId('in')).toContainElement(signIn)
    expect(signIn).toHaveAttribute('data-redirect', '/book')
    expect(screen.getByTestId('up')).toContainElement(screen.getByTestId('clerk-sign-up'))
  })
})

describe('when Clerk cannot load (final review, Important 1)', () => {
  it('the sign-in place says so and offers Reload, instead of staying blank', async () => {
    const reload = vi.fn()
    render(
      <SessionProvider navigate={vi.fn()} load={() => Promise.reject(new Error('chunk 404'))} reload={reload}>
        <Probe />
        <SignInForm redirectUrl="/book" />
      </SessionProvider>,
    )
    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't load sign-in. Check your connection, then reload the page.")
    expect(probe.seen).toMatchObject({ isLoaded: true, isSignedIn: false })
    screen.getByRole('button', { name: 'Reload' }).click()
    expect(reload).toHaveBeenCalled()
  })
})

// F7.0 (F70-D..F, 01 §3.31): Clerk loads only when something needs it
const flush = () => act(async () => {})
const bridge = () => import('../../src/auth/clerkBridge.jsx')

function WakeTwice() {
  const wake = useWakeSession()
  return (
    <button
      type="button"
      onClick={() => {
        wake()
        wake()
      }}
    >
      wake
    </button>
  )
}

describe('Clerk on demand (F7.0)', () => {
  it('FE-AUTH-LAZY-02: it does not load Clerk until something asks, and loads it once', async () => {
    const load = vi.fn(bridge)
    render(
      <SessionProvider navigate={vi.fn()} load={load}>
        <Probe />
        <WakeTwice />
      </SessionProvider>,
    )
    await flush()
    expect(load).not.toHaveBeenCalled()
    expect(probe.seen).toMatchObject({ isLoaded: false, isIdle: true })
    fireEvent.click(screen.getByRole('button', { name: 'wake' }))
    await waitFor(() => expect(probe.seen.isLoaded).toBe(true))
    expect(load).toHaveBeenCalledTimes(1)
    expect(probe.seen.isIdle).toBe(false)
  })

  it('FE-AUTH-LAZY-03: a hover on a Book or Sign in link loads it, once; other links do not', async () => {
    const load = vi.fn(bridge)
    render(
      <SessionProvider navigate={vi.fn()} load={load}>
        <a href="/#services">Services</a>
        <a href="/book">Book now</a>
        <a href="/book?service=x">Book this</a>
        <a href="/sign-in">Sign in</a>
      </SessionProvider>,
    )
    fireEvent.pointerOver(screen.getByText('Services'))
    await flush()
    expect(load).not.toHaveBeenCalled()
    fireEvent.pointerOver(screen.getByText('Book now'))
    await flush()
    expect(load).toHaveBeenCalledTimes(1)
    fireEvent.touchStart(screen.getByText('Sign in'))
    fireEvent.focusIn(screen.getByText('Book this'))
    await flush()
    expect(load).toHaveBeenCalledTimes(1)
  })

  for (const [name, fire] of [
    ['a touch', (el) => fireEvent.touchStart(el)],
    ['keyboard focus', (el) => fireEvent.focusIn(el)],
    ['a hover on a child of the link', (el) => fireEvent.pointerOver(el.firstChild)],
  ]) {
    it(`FE-AUTH-LAZY-03: ${name} on a Sign up link loads it`, async () => {
      const load = vi.fn(bridge)
      render(
        <SessionProvider navigate={vi.fn()} load={load}>
          <a href="/sign-up">
            <span>Create an account</span>
          </a>
        </SessionProvider>,
      )
      fire(screen.getByRole('link'))
      await flush()
      expect(load).toHaveBeenCalledTimes(1)
    })
  }

  it('FE-AUTH-LAZY-03: which links count', () => {
    for (const href of ['/book', '/book/booked/a1', '/book?service=x', '/sign-in', '/sign-up/verify', `${location.origin}/book`]) {
      expect(isWakeLink(href), href).toBe(true)
    }
    for (const href of ['/booking', '/#book', 'https://evil.example/book', '/account', '/', 'tel:+18685551234']) {
      expect(isWakeLink(href), href).toBe(false)
    }
  })

  it('FE-AUTH-LAZY-04: with the hint set it loads at once', async () => {
    localStorage.setItem(HINT_KEY, '1')
    const load = vi.fn(bridge)
    render(
      <SessionProvider navigate={vi.fn()} load={load}>
        <Probe />
      </SessionProvider>,
    )
    await waitFor(() => expect(probe.seen.isLoaded).toBe(true))
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('FE-AUTH-LAZY-04: Clerk saying signed in writes the hint; signed out removes it', async () => {
    const navigate = vi.fn()
    const tree = () => (
      <SessionProvider navigate={navigate}>
        <Probe />
        <Waker />
      </SessionProvider>
    )
    const { rerender } = render(tree())
    await waitFor(() => expect(probe.seen.isSignedIn).toBe(true))
    expect(localStorage.getItem(HINT_KEY)).toBe('1')
    clerk.auth = { ...clerk.auth, isSignedIn: false, userId: null }
    rerender(tree())
    await waitFor(() => expect(probe.seen.isSignedIn).toBe(false))
    expect(localStorage.getItem(HINT_KEY)).toBeNull()
  })

  it('FE-AUTH-LAZY-05: storage refusing access never breaks the session', async () => {
    const boom = () => {
      throw new Error('SecurityError')
    }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(boom)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(boom)
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(boom)
    expect(readSignedInHint()).toBe(false)
    const load = vi.fn(bridge)
    render(
      <SessionProvider navigate={vi.fn()} load={load}>
        <Probe />
        <Waker />
      </SessionProvider>,
    )
    await waitFor(() => expect(probe.seen.isSignedIn).toBe(true))
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('FE-AUTH-LAZY-06: a failed load after a hover keeps the page working and leaves the hint alone', async () => {
    const load = vi.fn(() => Promise.reject(new Error('offline')))
    render(
      <SessionProvider navigate={vi.fn()} load={load}>
        <Probe />
        <a href="/book">Book now</a>
      </SessionProvider>,
    )
    fireEvent.pointerOver(screen.getByText('Book now'))
    await waitFor(() => expect(probe.seen).toMatchObject({ isLoaded: true, isSignedIn: false }))
    expect(localStorage.getItem(HINT_KEY)).toBeNull()
    expect(screen.getByText('app')).toBeInTheDocument()
  })

  it('FE-AUTH-LAZY-07: ending the session removes the hint, even when sign-out fails', async () => {
    localStorage.setItem(HINT_KEY, '1')
    const queryClient = { clear: vi.fn() }
    await expect(endSession({ signOut: () => Promise.reject(new Error('net')), queryClient })).rejects.toThrow('net')
    expect(localStorage.getItem(HINT_KEY)).toBeNull()
  })
})

describe('the header hint flag (F7.0 review, Important 1)', () => {
  it('FE-AUTH-LAZY-08: a hover starts Clerk without marking the session as hinted', async () => {
    let resolve
    const load = vi.fn(() => new Promise((r) => (resolve = r)))
    render(
      <SessionProvider navigate={vi.fn()} load={load}>
        <Probe />
        <a href="/sign-in">Sign in</a>
      </SessionProvider>,
    )
    fireEvent.pointerOver(screen.getByText('Sign in'))
    await flush()
    expect(load).toHaveBeenCalledTimes(1)
    expect(probe.seen).toMatchObject({ isLoaded: false, isHinted: false })
    await act(async () => resolve(await bridge()))
  })

  it('FE-AUTH-LAZY-08: loading because of the hint is marked as hinted until Clerk answers', async () => {
    localStorage.setItem(HINT_KEY, '1')
    let resolve
    const load = vi.fn(() => new Promise((r) => (resolve = r)))
    render(
      <SessionProvider navigate={vi.fn()} load={load}>
        <Probe />
      </SessionProvider>,
    )
    await flush()
    expect(probe.seen).toMatchObject({ isLoaded: false, isHinted: true })
    await act(async () => resolve(await bridge()))
    await waitFor(() => expect(probe.seen.isLoaded).toBe(true))
  })
})

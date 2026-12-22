// Builds the handler the API client calls when a request ends signed out.
// Runs once at a time, and never from the sign-in or sign-up pages.
export function createSessionExpiryHandler({ endSession, navigate, getLocation }) {
  let running = false
  return function onSignedOut() {
    if (running) return
    const { pathname, search } = getLocation()
    if (pathname.startsWith('/sign-in') || pathname.startsWith('/sign-up')) return
    running = true
    Promise.resolve()
      .then(() => endSession())
      .catch(() => {})
      .then(() => {
        navigate(`/sign-in?redirect_url=${encodeURIComponent(pathname + search)}&reason=expired`, { replace: true })
      })
      .finally(() => {
        running = false
      })
  }
}

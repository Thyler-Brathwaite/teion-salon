// oxlint-disable react/only-export-components -- re-exports the adapter: provider, hook and forms together
// The session adapter's public face. Tests and e2e builds swap this file for test/support/fakeSession.jsx
// (vite.config.js); the real implementation loads Clerk lazily (clerkLazy.jsx, F6), and clerkBridge.jsx is
// the only file that imports Clerk.
export { SessionProvider, SignInForm, SignUpForm, useSession, useWakeSession } from './clerkLazy.jsx'

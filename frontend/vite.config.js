import path from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, normalizePath } from 'vite'
import svgr from 'vite-plugin-svgr'
import preloadPlugin from './src/perf/preloadPlugin.js'
import cspPlugin from './src/security/cspPlugin.js'
import seoPlugin from './src/seo/seoPlugin.js'

const sessionPath = normalizePath(path.resolve('src/auth/session.jsx'))
const fakePath = normalizePath(path.resolve('test/support/fakeSession.jsx'))

// In test and e2e builds, swap the Clerk session module for the fake one.
function fakeSession() {
  return {
    name: 'teion-fake-session',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true })
      if (resolved && normalizePath(resolved.id) === sessionPath) return fakePath
      return null
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), svgr(), seoPlugin(), preloadPlugin(), cspPlugin(), ...(mode === 'test' || mode === 'e2e' ? [fakeSession()] : [])],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['test/support/setup.js'],
    include: ['test/**/*.test.{js,jsx}'],
    env: { VITE_API_URL: 'http://api.test/api/v1' },
    restoreMocks: true,
    // Above the 5 s async wait in test/support/setup.js, so a slow wait fails with its own message
    testTimeout: 10_000,
    // Half the cores: under full parallel load the timer and preload tests flaked (F5, F7b; CLAUDE.md said to
    // cap the workers if it recurred)
    maxWorkers: '50%',
  },
}))

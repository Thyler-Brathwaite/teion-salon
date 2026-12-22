// Puts the content security policy in the built pages. A meta tag, not a host header: the hero's inline script
// changes whenever a photo's hashed name does, so the build hashes the page it wrote and the two can't drift apart.
// It must be the last plugin that touches index.html (preloadPlugin adds that script). Dev mode is unchanged.
import { createHash } from 'node:crypto'
import { loadEnv } from 'vite'
import { buildCsp, clerkHost } from './csp.js'

// The whole address the app calls, so a build can't go out that gets 404 for everything
const isApiUrl = (value) => /^https?:\/\/.+\/api\/v1$/.test(value ?? '') && URL.canParse(value)

// Throws, naming the variable but never its value, when a production build would publish a site that can't work.
export function cspSettings({ command, mode, env }) {
  const strict = command === 'build' && mode === 'production'
  const host = clerkHost(env.VITE_CLERK_PUBLISHABLE_KEY)
  if (strict && !isApiUrl(env.VITE_API_URL)) {
    throw new Error("VITE_API_URL is required for a production build (the API's address, e.g. https://api.example.com/api/v1)")
  }
  if (strict && !host) {
    throw new Error('VITE_CLERK_PUBLISHABLE_KEY is required for a production build (the pk_live_ or pk_test_ key from Clerk)')
  }
  return { apiUrl: env.VITE_API_URL, clerkHost: host }
}

const CHARSET = /<meta charset="[^"]*"\s*\/?>/i
const INLINE_SCRIPT = /<script((?:(?!\bsrc=)[^>])*)>([\s\S]*?)<\/script>/gi

export function addCsp(html, settings) {
  const charset = CHARSET.exec(html)
  if (!charset) throw new Error('csp: no charset tag')
  const scriptHashes = [...html.matchAll(INLINE_SCRIPT)]
    // structured data is data: browsers never run it, so it needs no hash
    .filter(([, attrs]) => !/type="application\/ld\+json"/.test(attrs))
    // browsers read \r\n as \n before hashing
    .map(([, , text]) => `'sha256-${createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('base64')}'`)
  const at = charset.index + charset[0].length
  const tag = `<meta http-equiv="Content-Security-Policy" content="${buildCsp({ ...settings, scriptHashes })}" />`
  return `${html.slice(0, at)}\n    ${tag}${html.slice(at)}`
}

export default function cspPlugin() {
  let settings
  return {
    name: 'teion-csp',
    configResolved(config) {
      settings = cspSettings({ command: config.command, mode: config.mode, env: loadEnv(config.mode, process.cwd(), 'VITE_') })
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        return ctx.bundle ? addCsp(html, settings) : undefined
      },
    },
  }
}

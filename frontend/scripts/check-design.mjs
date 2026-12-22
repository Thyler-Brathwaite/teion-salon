// Design check: CSS outside tokens.css and the legacy files must use tokens (09 §7, §12, §14).
// Problems: raw colours, "transition: all", and :hover outside a (hover: hover) media query.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

// CSS files exempt from the check (path relative to src/css). Empty since F2: every file uses tokens.
export const LEGACY = []

const RAW_COLOUR = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/g
const TRANSITION_ALL = /\btransition(?:-property)?\s*:[^;{}]*\ball\b/g

// Comments, quoted strings and url(...) contents are blanked so that a ";" or "{" inside
// them can't confuse the scan and a "#fragment" in a url isn't taken for a colour.
function sanitize(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""')
    .replace(/url\([^)]*\)/gi, 'url()')
}

// A file named by its path relative to src/css/ (forward slashes) is legacy only if listed.
export function isLegacyPath(relativePath) {
  return LEGACY.includes(relativePath.split(path.sep).join('/'))
}

export function checkCss(text) {
  const css = sanitize(text)
  const problems = []

  // Split into segments ending in "{" (selectors and at-rule preludes), ";" or "}" (declarations).
  // Only declarations can hold a colour, so "#main { ... }" is never a colour.
  const stack = []
  let segment = ''
  for (const ch of css) {
    if (ch === '{') {
      const query = segment.trim()
      const inHover = stack.some(Boolean)
      const opensHoverMedia = /^@media\b/i.test(query) && /hover\s*:\s*hover/i.test(query) && /pointer\s*:\s*fine/i.test(query)
      if (!query.startsWith('@') && /:hover\b/.test(query) && !inHover) {
        problems.push(`"${query}": :hover must sit inside @media (hover: hover) and (pointer: fine)`)
      }
      stack.push(opensHoverMedia)
      segment = ''
    } else if (ch === '}' || ch === ';') {
      for (const m of segment.matchAll(RAW_COLOUR)) problems.push(`raw colour "${m[0]}": use a token`)
      for (const m of segment.matchAll(TRANSITION_ALL)) problems.push(`"${m[0].trim()}": name the properties instead of "all"`)
      if (ch === '}') stack.pop()
      segment = ''
    } else {
      segment += ch
    }
  }
  return problems
}

function* cssFiles(dir) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) yield* cssFiles(full)
    else if (name.endsWith('.css')) yield full
  }
}

function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const src = path.join(root, 'src')
  const tokens = path.join(src, 'styles', 'tokens.css')
  let count = 0
  for (const file of cssFiles(src)) {
    if (file === tokens || isLegacyPath(path.relative(path.join(src, 'css'), file))) continue
    for (const problem of checkCss(readFileSync(file, 'utf8'))) {
      console.error(`${path.relative(root, file)}: ${problem}`)
      count++
    }
  }
  if (count > 0) {
    console.error(`check:design found ${count} problem(s)`)
    process.exit(1)
  }
  console.log('check:design ok')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()

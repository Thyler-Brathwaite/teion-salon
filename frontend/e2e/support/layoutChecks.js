// Page checks shared by the landing and customer specs.
import AxeBuilder from '@axe-core/playwright'

// FE-RSP-01: what sticks out past the viewport's edges, and whether html/body hide overflow.
export function findOverflow(page) {
  return page.evaluate(() => {
    const vw = window.innerWidth
    // An element past the edge is fine only when an ancestor that clips (overflow not visible) holds it in.
    const clippedInside = (el) => {
      for (let a = el.parentElement; a && a.id !== 'root' && a !== document.body; a = a.parentElement) {
        if (getComputedStyle(a).overflowX !== 'visible') {
          const ar = a.getBoundingClientRect()
          return ar.left >= -1 && ar.right <= vw + 1
        }
      }
      return false
    }
    const out = []
    const check = (rect, el, what) => {
      if (rect.width < 1 || rect.height < 1) return
      if ((rect.right > vw + 1 || rect.left < -1) && !clippedInside(el)) {
        out.push(`${what} ${el.tagName.toLowerCase()}.${[...el.classList].join('.')} ${Math.round(rect.left)}..${Math.round(rect.right)}`)
      }
    }
    const skip = 'script, style, noscript, dialog:not([open]), .visually-hidden, .skip-link'
    for (const el of document.body.querySelectorAll('*')) {
      if (el.closest(skip) || getComputedStyle(el).visibility === 'hidden') continue
      check(el.getBoundingClientRect(), el, 'box')
    }
    // Text can run past its own box (white-space: nowrap), so measure the text itself too.
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement
      if (!n.textContent.trim() || el.closest(skip)) continue
      const range = document.createRange()
      range.selectNodeContents(n)
      check(range.getBoundingClientRect(), el, 'text')
    }
    return {
      fits: document.documentElement.scrollWidth <= vw,
      html: getComputedStyle(document.documentElement).overflowX,
      body: getComputedStyle(document.body).overflowX,
      outside: out,
    }
  })
}

// FE-A11Y-03/05: axe's serious and critical findings, as "rule: targets".
export async function axeSerious(page) {
  const results = await new AxeBuilder({ page }).analyze()
  return results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
}

// FE-RSP-09: app-screen type inside <main>. condensed = visible condensed text elements; sizes = distinct
// font sizes; small = running text under 15 px (hints and counters may be 14); spacedCaps = letter-spaced
// or capitalised text outside the one title; targets = links and buttons under 44 px (inline links exempt).
export function appTypography(page) {
  return page.evaluate(() => {
    const main = document.querySelector('main')
    const skip = 'script, style, noscript, dialog:not([open]), .visually-hidden'
    const visible = (el) => {
      const r = el.getBoundingClientRect()
      return r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== 'hidden'
    }
    const name = (el) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} "${el.textContent.trim().slice(0, 30)}"`
    const parents = new Set()
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement
      if (!n.textContent.trim() || el.closest(skip) || !visible(el)) continue
      parents.add(el)
    }
    const condensed = new Set()
    const sizes = new Set()
    const small = []
    const spacedCaps = []
    for (const el of parents) {
      const cs = getComputedStyle(el)
      const fs = parseFloat(cs.fontSize)
      sizes.add(Math.round(fs * 10) / 10)
      if (cs.fontStretch !== '100%' && cs.fontStretch !== 'normal') condensed.add(el.closest('h1') ?? el)
      // Hints, counters and the calendar's legend may be 14 px (09 §7)
      const hint = el.closest('.field-hint, .field-count, .cal-key')
      if (fs < (hint ? 14 : 15) - 0.1) small.push(`${name(el)} ${fs}px`)
      const ls = cs.letterSpacing === 'normal' ? 0 : parseFloat(cs.letterSpacing)
      if (!el.closest('h1') && (ls / fs > 0.01 || cs.textTransform === 'uppercase')) spacedCaps.push(name(el))
    }
    const targets = []
    // Inside a 1 px clipped box (a visually hidden helper, e.g. React Aria's screen-reader buttons)
    const hidden = (el) => el.closest('[style*="clip"]')?.getBoundingClientRect().width <= 1
    for (const el of main.querySelectorAll('a, button')) {
      if (!visible(el) || el.closest(skip) || hidden(el)) continue
      // Inline targets inside a sentence are exempt (WCAG 2.5.8): links, and link-styled buttons such as Refresh
      if (el.matches('a, .link-button') && el.closest('p, li, label, small') && !el.closest('.error-summary')) continue
      const h = el.getBoundingClientRect().height
      if (h < 44) targets.push(`${name(el)} ${Math.round(h)}px`)
    }
    return { condensed: condensed.size, sizes: [...sizes].sort((a, b) => a - b), small, spacedCaps, targets }
  })
}

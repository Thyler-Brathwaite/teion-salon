// React attaches its handlers at the root, so `element.onclick` is always null. The props live on the
// element under a key starting with "__reactProps$"; read them from there (Ruling G).
const ALLOWED = new Set(['a', 'button', 'summary', 'input', 'select', 'dialog'])

export function elementsWithBadClickHandler(root) {
  const bad = []
  for (const el of root.querySelectorAll('*')) {
    const key = Object.keys(el).find((k) => k.startsWith('__reactProps$'))
    if (!key || typeof el[key]?.onClick !== 'function') continue
    if (!ALLOWED.has(el.tagName.toLowerCase())) bad.push(el)
  }
  return bad
}

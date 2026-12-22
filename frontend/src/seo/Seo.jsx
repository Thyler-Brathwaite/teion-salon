import { useEffect } from 'react'
import { SITE } from './site.js'

// Edits the head elements that index.html already holds, through the DOM; restores them on unmount.
export default function Seo({ title, description, path = '/', noindex = false }) {
  useEffect(() => {
    const undo = []
    if (title) {
      const before = document.title
      document.title = title
      undo.push(() => {
        document.title = before
      })
    }
    const base = SITE.url || window.location.origin
    const setAttr = (selector, create, attr, value) => {
      let el = document.head.querySelector(selector)
      let created = false
      if (!el) {
        el = create()
        document.head.appendChild(el)
        created = true
      }
      const before = el.getAttribute(attr)
      el.setAttribute(attr, value)
      undo.push(() => (created ? el.remove() : el.setAttribute(attr, before ?? '')))
    }
    const tag = (name, attrs) => () => {
      const el = document.createElement(name)
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
      return el
    }
    if (description) {
      setAttr('meta[name="description"]', tag('meta', { name: 'description' }), 'content', description)
    }
    if (noindex) {
      // A noindex page has no canonical: take the index.html one out while it shows, and put it back after.
      const canonical = document.head.querySelector('link[rel="canonical"]')
      if (canonical) {
        const next = canonical.nextSibling
        canonical.remove()
        undo.push(() => document.head.insertBefore(canonical, next && next.parentNode === document.head ? next : null))
      }
    } else {
      setAttr('link[rel="canonical"]', tag('link', { rel: 'canonical' }), 'href', base + path)
    }
    if (noindex) {
      const robots = tag('meta', { name: 'robots', content: 'noindex' })()
      document.head.appendChild(robots)
      undo.push(() => robots.remove())
    }
    return () => undo.reverse().forEach((fn) => fn())
  }, [title, description, path, noindex])
  return null
}

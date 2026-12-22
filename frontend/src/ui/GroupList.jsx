import { useEffect, useRef } from 'react'
import { Button, Disclosure, DisclosureGroup, DisclosurePanel, Heading } from 'react-aria-components'

// One-line group rows (pricing part 1, round 3): a disclosure that opens in place, one at a time,
// or a link when the group has nothing to open (`href`). Knows nothing of the API; the caller
// passes its router's link component and owns which group is open.
// items: [{ key, title, meta, href?, content? }]
export default function GroupList({ items, expandedKey = null, onExpandedChange, focusKey = null, LinkComponent }) {
  const triggers = useRef(new Map())
  // A group named in the URL takes focus once, so a keyboard or screen reader starts there (FE-BKG-17)
  const focused = useRef(false)
  useEffect(() => {
    if (focused.current || !focusKey) return
    const el = triggers.current.get(focusKey)
    if (el) {
      el.focus()
      focused.current = true
    }
  }, [focusKey, items])

  return (
    <DisclosureGroup
      className="group-list"
      expandedKeys={expandedKey ? [expandedKey] : []}
      onExpandedChange={(keys) => onExpandedChange?.([...keys][0] ?? null)}
    >
      {items.map((item) => {
        // The name is the words shown, in the same order, with commas for listening; the mark is drawn
        // by CSS, so it is no part of the visible text (WCAG 2.5.3)
        const label = `${item.title}, ${item.meta}`
        const words = (
          <>
            <span className="group-name">{item.title}</span> <span className="group-meta">{item.meta}</span>
          </>
        )
        if (item.href) {
          return (
            <LinkComponent key={item.key} className="group-row" to={item.href} aria-label={label}>
              {words}
              <span className="group-mark" data-mark="›" aria-hidden="true" />
            </LinkComponent>
          )
        }
        return (
          <Disclosure key={item.key} id={item.key} className="group-disclosure">
            {({ isExpanded }) => (
              <>
                <Heading level={2} className="group-heading">
                  <Button slot="trigger" className="group-row" aria-label={label} ref={(el) => (el ? triggers.current.set(item.key, el) : triggers.current.delete(item.key))}>
                    {words}
                    <span className="group-mark" data-mark={isExpanded ? '−' : '+'} aria-hidden="true" />
                  </Button>
                </Heading>
                <DisclosurePanel>
                  {/* The padding sits inside, so a closed panel takes no room */}
                  <div className="group-panel">{item.content}</div>
                </DisclosurePanel>
              </>
            )}
          </Disclosure>
        )
      })}
    </DisclosureGroup>
  )
}

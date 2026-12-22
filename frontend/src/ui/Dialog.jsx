import { useEffect, useRef } from 'react'
import '../css/ui/Dialog.css'

const PHONE = '(max-width: 767px)'
// How far (px), or how fast (px/ms) with some distance, a downward drag must go to close the sheet
const CLOSE_AFTER = 80
const FLICK = 0.6

// A modal on the native <dialog> (as the mobile menu, R6): showModal gives the focus trap, Esc and the
// inert page. A bottom sheet on phones, a centred card from 768 px (F5-I). The element marked
// data-autofocus gets the focus on opening, and again whenever `focusKey` changes (the content changed).
// Step D, idea 17: on phones the sheet follows a downward drag from its handle or its own padding; let go
// far enough (or with a flick) and it closes as Keep does (onClose), otherwise it springs back.
// variant="admin": a centred card on the admin theme. variant="panel" (F7A-H): the admin's Book sheet: a bottom sheet on phones, a right side panel from 768 px, on the
// admin theme (no customer field). `instant` (data-instant) opens and closes it with no motion: it was opened or
// closed from the keyboard (spec §6). onEscape hears Esc before the close it causes.
export default function Dialog({ open, onClose, onEscape, labelledBy, focusKey, className = '', variant, instant = false, children }) {
  const ref = useRef(null)
  const drag = useRef(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    else if (!open && dialog.open) dialog.close()
  }, [open])

  useEffect(() => {
    if (open) ref.current?.querySelector('[data-autofocus]')?.focus()
  }, [open, focusKey])

  const onPointerDown = (event) => {
    const dialog = ref.current
    if (!dialog || typeof window.matchMedia !== 'function' || !window.matchMedia(PHONE).matches) return
    // A press on a control, or inside a sheet scrolled down, is not a drag
    if (event.target.closest?.('input, textarea, select, button, a, label, summary, [role="option"]') || dialog.scrollTop > 0) return
    drag.current = { y: event.clientY, t: performance.now(), dy: 0 }
    dialog.setPointerCapture?.(event.pointerId)
    dialog.style.transition = 'none'
  }

  const onPointerMove = (event) => {
    if (!drag.current) return
    drag.current.dy = Math.max(0, event.clientY - drag.current.y)
    ref.current.style.translate = `0 ${drag.current.dy}px`
  }

  const onPointerEnd = () => {
    const d = drag.current
    if (!d) return
    drag.current = null
    const dialog = ref.current
    dialog.style.transition = ''
    dialog.style.translate = ''
    const speed = d.dy / Math.max(1, performance.now() - d.t)
    if (d.dy > CLOSE_AFTER || (speed > FLICK && d.dy > 20)) onClose()
  }

  return (
    <dialog
      ref={ref}
      className={['dialog', variant ? `dialog--${variant}` : '', className].filter(Boolean).join(' ')}
      data-field={variant ? undefined : 'bone'}
      data-instant={instant ? '' : undefined}
      aria-labelledby={labelledBy}
      // React passes a nested dialog's close and cancel up the tree: only this dialog's own count (final review)
      onCancel={(event) => (event.target === ref.current ? onEscape?.() : undefined)}
      onClose={(event) => (event.target === ref.current ? onClose?.() : undefined)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onClick={(event) => {
        // A click on the backdrop lands on the <dialog> itself, but so does one on the sheet's own padding:
        // only a click outside the sheet's box closes it
        if (event.target !== ref.current) return
        const r = ref.current.getBoundingClientRect()
        const inside = event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom
        if (!inside) onClose()
      }}
    >
      <div className="dialog-handle" aria-hidden="true" />
      <div className="dialog-body">{open ? children : null}</div>
    </dialog>
  )
}

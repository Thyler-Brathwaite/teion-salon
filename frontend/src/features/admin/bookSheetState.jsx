// oxlint-disable react/only-export-components -- the hook belongs beside its provider
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'

const BookSheetContext = createContext(null)
const EMPTY = { open: false, instant: false, draft: {}, reschedule: null, landedId: null, ask: null }

// A draft ready to book: opening the sheet again asks Continue or Start over before merging anything (F7B-T)
const complete = (d) => Boolean(d.client && d.service && d.startAt)

// The Book sheet's state, kept at the shell (F7A-J): open or not, opened from the keyboard or not (then
// nothing moves, spec §6), the half-filled draft (client, service, day, time, notes, email), which survives
// closing until it is booked, cleared, or the page reloads; a reschedule (its own, never kept); and the
// appointment just booked, so the strip can play its "lands" moment once.
export function BookSheetProvider({ children }) {
  const [state, setState] = useState(EMPTY)
  const returnTo = useRef(null)
  const wasOpen = useRef(false)

  const remember = () => {
    const el = document.activeElement
    returnTo.current = el && el !== document.body ? el : null
  }
  const openBook = useCallback((prefill = {}, { instant = false } = {}) => {
    remember()
    setState((s) =>
      complete(s.draft) ? { ...s, open: true, instant, reschedule: null, ask: { prefill } } : { ...s, open: true, instant, reschedule: null, ask: null, draft: { ...s.draft, ...prefill } },
    )
  }, [])
  // Continue keeps the leftover booking as it was; Start over drops it and takes what the sheet was opened with
  const answerAsk = useCallback(
    (answer) => setState((s) => (s.ask ? { ...s, ask: null, draft: answer === 'restart' ? { ...s.ask.prefill } : s.draft } : s)),
    [],
  )
  const openReschedule = useCallback((appointment, { instant = false } = {}) => {
    remember()
    setState((s) => ({ ...s, open: true, instant, reschedule: appointment, ask: null }))
  }, [])
  const closeBook = useCallback(({ instant = false } = {}) => setState((s) => (s.open ? { ...s, open: false, instant } : s)), [])
  const updateDraft = useCallback((patch) => setState((s) => ({ ...s, draft: { ...s.draft, ...patch } })), [])
  const clearDraft = useCallback(() => setState((s) => ({ ...s, draft: {} })), [])
  const clearLanded = useCallback(() => setState((s) => (s.landedId ? { ...s, landedId: null } : s)), [])
  // A booking that answered after its sheet was closed: mark the landing, and empty the draft only while the
  // sheet is still closed (a sheet opened since belongs to the next caller)
  const finishLate = useCallback(
    (id, { keepDraft = false } = {}) =>
      setState((s) => {
        if (s.ask && !keepDraft) return { ...s, landedId: id, ask: null, draft: { ...s.ask.prefill } }
        return s.open || keepDraft ? { ...s, landedId: id } : { ...s, landedId: id, draft: {} }
      }),
    [],
  )
  const finish = useCallback(
    (id) => setState((s) => ({ ...s, open: false, instant: false, landedId: id, reschedule: null, draft: s.reschedule ? s.draft : {} })),
    [],
  )

  // Focus goes back to whatever opened the sheet
  useEffect(() => {
    if (wasOpen.current && !state.open && returnTo.current?.isConnected) returnTo.current.focus()
    wasOpen.current = state.open
  }, [state.open])

  // N opens the sheet from anywhere, except while typing in a field or while another dialog is open
  useEffect(() => {
    const onKey = (e) => {
      if ((e.key !== 'n' && e.key !== 'N') || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
      if (e.target?.closest?.('input, textarea, select, [contenteditable="true"], [role="combobox"]')) return
      if (document.querySelector('dialog[open]')) return
      e.preventDefault()
      openBook({}, { instant: true })
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [openBook])

  const value = useMemo(
    () => ({ ...state, openBook, openReschedule, closeBook, updateDraft, clearDraft, clearLanded, finish, finishLate, answerAsk }),
    [state, openBook, openReschedule, closeBook, updateDraft, clearDraft, clearLanded, finish, finishLate, answerAsk],
  )
  return <BookSheetContext.Provider value={value}>{children}</BookSheetContext.Provider>
}

export function useBookSheet() {
  const value = useContext(BookSheetContext)
  if (!value) throw new Error('useBookSheet must be used inside BookSheetProvider')
  return value
}

// A click from the keyboard (Enter or Space on a button) has no pointer detail: open without motion then
export const fromKeyboard = (event) => event?.detail === 0

import { useEffect, useRef } from 'react'
import { hasNavigated } from '../lib/routeFocus.js'
import { useDocumentTitle } from '../lib/useDocumentTitle.js'
import '../css/pages/AppPage.css'

export default function PageTitle({ children, title }) {
  const ref = useRef(null)
  useDocumentTitle(title ?? (typeof children === 'string' ? children : ''))
  useEffect(() => {
    if (hasNavigated()) ref.current?.focus({ preventScroll: true })
  }, [])
  return (
    <h1 tabIndex={-1} className="page-title" ref={ref}>
      {children}
    </h1>
  )
}

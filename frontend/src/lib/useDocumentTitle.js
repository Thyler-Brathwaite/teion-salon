import { useEffect } from 'react'
import { SITE } from '../seo/site.js'

export function useDocumentTitle(title) {
  useEffect(() => {
    document.title = `${title} · ${SITE.name}`
    return () => {
      document.title = SITE.defaultTitle
    }
  }, [title])
}

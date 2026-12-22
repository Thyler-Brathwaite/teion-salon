import { SITE } from '../../seo/site.js'

// Renders a copy string, turning each {phone} into the salon's tel: link.
export default function WithPhone({ text }) {
  const parts = text.split('{phone}')
  return parts.map((part, i) => (
    <span key={i}>
      {part}
      {i < parts.length - 1 ? <a href={SITE.phoneHref}>{SITE.phoneDisplay}</a> : null}
    </span>
  ))
}

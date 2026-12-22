// Line breaks and tabs become single spaces, then trimmed (OD-19).
export function singleLine(text) {
  return String(text ?? '').replace(/[\r\n\t]+/g, ' ').trim()
}

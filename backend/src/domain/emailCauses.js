// F7B-D: the sender's lastError on a failed email → one plain cause for the Problems page
export const EMAIL_CAUSES = ['address', 'key', 'service_down', 'build', 'stuck', 'other'];

export function causeOf(lastError) {
  if (!lastError) return 'other';
  if (lastError === 'render_failed') return 'build';
  if (lastError === 'too_many_attempts') return 'stuck';
  if (/^(permanent|transient) (401|403)$/.test(lastError)) return 'key';
  if (/^permanent( |$)/.test(lastError)) return 'address';
  if (/^transient( |$)/.test(lastError)) return 'service_down';
  return 'other';
}

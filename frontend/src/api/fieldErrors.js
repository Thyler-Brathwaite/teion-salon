// The server's VALIDATION_FAILED details as { [bodyField]: firstMessage } (04 §4).
export function fieldErrorsFrom(error) {
  if (error?.code !== 'VALIDATION_FAILED') return {}
  const out = {}
  for (const f of error.details?.fields ?? []) {
    if (f.location === 'body' && f.path && !(f.path in out)) out[f.path] = f.message
  }
  return out
}

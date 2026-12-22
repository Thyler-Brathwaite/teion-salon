// Sorted keys and Dates as ISO strings, so equal values always serialize the
// same (cursor filter hashes, idempotency request hashes): a Z instant and a
// -04:00 offset for the same moment hash alike.
export function stable(value) {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((k) => [k, stable(value[k])]));
  }
  return value;
}

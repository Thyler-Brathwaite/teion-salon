// The host and database a connection string points at, safe to print: never the user or password. A pattern, not
// URL, because Atlas also hands out strings that list several hosts.
export function describeMongoUri(uri) {
  const match = /^mongodb(?:\+srv)?:\/\/(?:[^@/]*@)?([^/?]+)(?:\/([^?]*))?/.exec(uri);
  return { host: match?.[1] ?? '', name: match?.[2] ?? '' };
}

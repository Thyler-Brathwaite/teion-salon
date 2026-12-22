import { createHash } from 'node:crypto';
import { domainError } from '../domain/domainErrors.js';
import { stable } from './stable.js';

// Keyset pagination cursors (04 §8): base64url of JSON [atIso, id, filterHash].
// The filter hash ties a cursor to the filters it was issued for.
export const filterHashOf = (object) =>
  createHash('sha256').update(JSON.stringify(stable(object))).digest('hex').slice(0, 16);

export const encodeCursor = ({ at, id }, filterHash) =>
  Buffer.from(JSON.stringify([at.toISOString(), id, filterHash])).toString('base64url');

const invalid = () =>
  domainError('VALIDATION_FAILED', {
    fields: [{ location: 'query', path: 'cursor', message: 'The cursor is not valid' }],
  });

export function decodeCursor(cursor, filterHash) {
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw invalid();
  }
  if (!Array.isArray(parsed) || parsed.length !== 3) throw invalid();
  const [atIso, id, hash] = parsed;
  if (typeof atIso !== 'string' || typeof id !== 'string' || typeof hash !== 'string') throw invalid();
  const at = new Date(atIso);
  if (Number.isNaN(at.getTime()) || at.toISOString() !== atIso) throw invalid();
  if (!/^[0-9a-f]{24}$/i.test(id)) throw invalid();
  if (hash !== filterHash) throw invalid();
  return { at, id };
}

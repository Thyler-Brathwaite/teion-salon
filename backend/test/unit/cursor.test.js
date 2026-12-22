import { describe, it, expect } from 'vitest';
import { encodeCursor, decodeCursor, filterHashOf } from '../../src/lib/cursor.js';

const b64 = (s) => Buffer.from(s).toString('base64url');
const ID = '65f1a2b3c4d5e6f708192a3b';
const hash = filterHashOf({ status: 'waiting' });

describe('cursor', () => {
  it('U-CUR-01: encode then decode round-trips at and id', () => {
    const at = new Date('2026-11-04T14:00:00.000Z');
    expect(decodeCursor(encodeCursor({ at, id: ID }, hash), hash)).toEqual({ at, id: ID });
  });

  it('filterHashOf is stable across key order and 16 hex characters long', () => {
    expect(filterHashOf({ a: 1, b: 2 })).toBe(filterHashOf({ b: 2, a: 1 }));
    expect(filterHashOf({ a: 1 })).toMatch(/^[0-9a-f]{16}$/);
  });

  it('U-CUR-02: bad cursors throw VALIDATION_FAILED on the cursor query field', () => {
    const good = { at: new Date('2026-11-04T14:00:00.000Z'), id: ID };
    const bad = [
      '%%%',
      b64('{}'),
      b64('["x","y","h"]'),
      encodeCursor(good, filterHashOf({ status: 'other' })),
      encodeCursor({ ...good, id: 'not-an-object-id' }, hash),
    ];
    for (const cursor of bad) {
      let error;
      try {
        decodeCursor(cursor, hash);
      } catch (e) {
        error = e;
      }
      expect(error, cursor).toMatchObject({ code: 'VALIDATION_FAILED', status: 400 });
      expect(error.details.fields).toEqual([expect.objectContaining({ location: 'query', path: 'cursor' })]);
    }
  });
});

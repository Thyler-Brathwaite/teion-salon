import { describe, it, expect } from 'vitest';
import { causeOf, EMAIL_CAUSES } from '../../src/domain/emailCauses.js';

// F7B-D: a failed email's lastError → one plain cause
describe('email causes (B6c, F7B-D)', () => {
  it.each([
    ['permanent 422', 'address'],
    ['permanent 400', 'address'],
    ['permanent 401', 'key'],
    ['transient 401', 'key'],
    ['transient 403', 'key'],
    ['transient 503', 'service_down'],
    ['transient 429', 'service_down'],
    ['transient', 'service_down'],
    ['render_failed', 'build'],
    ['too_many_attempts', 'stuck'],
    ['provider said no', 'other'],
    [null, 'other'],
  ])('%s → %s', (lastError, cause) => {
    expect(causeOf(lastError)).toBe(cause);
  });

  it('lists every cause once', () => {
    expect(EMAIL_CAUSES).toEqual(['address', 'key', 'service_down', 'build', 'stuck', 'other']);
  });
});

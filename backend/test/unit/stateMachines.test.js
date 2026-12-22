import { describe, it, expect } from 'vitest';
import { nextAppointmentStatus, nextClientStatus, nextClientTier } from '../../src/domain/stateMachines.js';

// Every (from, action) pair. Anything not listed in `allowed` must be refused (02 §3).
function checkTable(next, states, actions, allowed) {
  for (const from of states) {
    for (const action of actions) {
      const key = `${from} + ${action}`;
      if (key in allowed) {
        expect(next(from, action), key).toBe(allowed[key]);
      } else {
        expect(() => next(from, action), key).toThrow(expect.objectContaining({ code: 'INVALID_STATE_TRANSITION', status: 409 }));
      }
    }
  }
}

describe('state machines (U-SM)', () => {
  it('U-SM-01 appointment transitions', () => {
    checkTable(nextAppointmentStatus, ['confirmed', 'cancelled', 'completed', 'no_show'], ['cancel', 'reschedule', 'complete', 'no_show'], {
      'confirmed + cancel': 'cancelled',
      'confirmed + reschedule': 'confirmed',
      'confirmed + complete': 'completed',
      'confirmed + no_show': 'no_show',
      'completed + no_show': 'no_show', // owner correction
      'no_show + complete': 'completed', // owner correction
    });
  });

  it('U-SM-02 client status transitions', () => {
    checkTable(nextClientStatus, [null, 'pending', 'approved', 'rejected', 'suspended'], ['apply', 'approve', 'reject', 'suspend', 'reinstate', 'reopen'], {
      'null + apply': 'pending',
      'pending + approve': 'approved',
      'pending + reject': 'rejected',
      'approved + suspend': 'suspended',
      'suspended + reinstate': 'approved',
      'rejected + reopen': 'pending',
    });
  });

  it('U-SM-02 client tier transitions', () => {
    checkTable(nextClientTier, ['new', 'returning'], ['appointment_completed', 'set_returning', 'set_new'], {
      'new + appointment_completed': 'returning', // automatic
      'returning + appointment_completed': 'returning', // already returning: no change, no error
      'new + set_returning': 'returning', // owner
      'returning + set_new': 'new', // owner only
    });
  });

  it('unknown states or actions are programming errors, not 409s', () => {
    expect(() => nextAppointmentStatus('confirmed', 'teleport')).toThrow(expect.not.objectContaining({ code: 'INVALID_STATE_TRANSITION' }));
    expect(() => nextClientStatus('banned', 'approve')).toThrow(expect.not.objectContaining({ code: 'INVALID_STATE_TRANSITION' }));
  });
});

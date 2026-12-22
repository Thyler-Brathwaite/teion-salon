import { describe, it, expect } from 'vitest';
import { eligibilityOf } from '../../src/domain/eligibility.js';

const settings = { maxUpcomingPerClient: 3 };
const openWindow = { open: true, nextWindowOpensAt: null, windowId: 'w1', hasPlace: true };
const closedWindow = { open: false, nextWindowOpensAt: new Date('2026-12-01T00:00:00Z'), windowId: null, hasPlace: false };
const client = (status, tier) => ({ status, tier });
const run = (c, window, upcomingCount = 0) => eligibilityOf({ client: c, window, upcomingCount, settings });

describe('eligibilityOf', () => {
  it('no client -> NO_APPLICATION', () => {
    expect(run(null, closedWindow)).toMatchObject({ canBook: false, reason: 'NO_APPLICATION', maxUpcoming: 3 });
  });
  it.each([
    ['pending', 'PENDING'],
    ['rejected', 'REJECTED'],
    ['suspended', 'SUSPENDED'],
  ])('%s -> %s', (status, reason) => {
    expect(run(client(status, 'returning'), openWindow)).toMatchObject({ canBook: false, reason });
  });
  it('first match wins: pending client with no window -> PENDING', () => {
    expect(run(client('pending', 'new'), closedWindow).reason).toBe('PENDING');
  });
  it('new tier, window closed -> NEW_CLIENT_WINDOW_CLOSED with next opening', () => {
    const r = run(client('approved', 'new'), closedWindow);
    expect(r).toMatchObject({ canBook: false, reason: 'NEW_CLIENT_WINDOW_CLOSED', nextWindowOpensAt: closedWindow.nextWindowOpensAt });
  });
  it('new tier, window open but no place -> LIMIT_REACHED', () => {
    expect(run(client('approved', 'new'), { ...openWindow, hasPlace: false }).reason).toBe('LIMIT_REACHED');
  });
  it('upcoming at the cap -> LIMIT_REACHED', () => {
    expect(run(client('approved', 'returning'), openWindow, 3)).toMatchObject({ canBook: false, reason: 'LIMIT_REACHED', upcomingCount: 3 });
  });
  it('approved returning -> can book', () => {
    expect(run(client('approved', 'returning'), closedWindow, 2)).toEqual({ canBook: true, reason: null, nextWindowOpensAt: null, upcomingCount: 2, maxUpcoming: 3 });
  });
  it('approved new with open window and place -> can book', () => {
    expect(run(client('approved', 'new'), openWindow).canBook).toBe(true);
  });
});

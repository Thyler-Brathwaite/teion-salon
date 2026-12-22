// All time-dependent code takes a clock so tests can freeze and move time.
export const systemClock = {
  now: () => new Date(),
};

export function createFixedClock(start) {
  let current = new Date(start).getTime();
  return {
    now: () => new Date(current),
    set: (instant) => {
      current = new Date(instant).getTime();
    },
    advance: (ms) => {
      current += ms;
    },
  };
}

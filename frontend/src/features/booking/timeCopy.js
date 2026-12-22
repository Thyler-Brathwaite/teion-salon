// The time step's words (12 §6, mockup #book3, #conflict).
export const TIME_COPY = {
  trinidad: 'Trinidad time',
  updated: (clock) => `updated ${clock}`,
  refresh: 'Refresh',
  groupLabel: (day) => `Times on ${day} (Trinidad time)`,
  count: (n) => `${n} ${n === 1 ? 'time' : 'times'} available`,
  morning: 'Morning',
  afternoon: 'Afternoon',
  noMorning: 'No morning times left.',
  noAfternoon: 'No afternoon times left.',
  noneLeft: 'No times left on this day.',
  pickAnotherDay: 'Pick another day',
  standbyDay: 'Join the standby list for this day',
  noneSuit: 'No time suits?',
  continue: 'Continue',
}

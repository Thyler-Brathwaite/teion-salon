// Words for booking outcomes (12 §6, §8; the ones marked new in the F4 plan, F4-R).
export const SUBMIT_COPY = {
  bookedToast: "You're booked.",
  takenToast: 'That time was just booked.',
  takenTitle: 'That time was just booked',
  taken: (day) => `That time was just booked by someone else. Here are the times still open on ${day}.`,
  callSooner: 'For sooner, call {phone}.',
  busy: 'The diary is busy. Trying again…',
  confirming: 'Still confirming your booking…',
  wait: (seconds) =>
    seconds > 90
      ? `Too many tries. Please wait about ${Math.ceil(seconds / 60)} minutes.`
      : `Too many tries. Please wait ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.`,
  justTaken: 'Just taken',
  noneLeftThatDay: 'No times left that day.',
  chooseAnotherDay: 'Choose another day',
  // The unknown-outcome check (F5-Q, new copy for the owner's review)
  wentThrough: (when) => `It looks like your ${when} booking went through.`,
  seeBooking: 'See the booking',
  checkFailed: "We couldn't check whether your earlier booking went through. Please try again.",
}

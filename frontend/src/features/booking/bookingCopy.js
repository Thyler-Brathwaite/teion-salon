// The booking flow's words (12 §6; the strings marked new in the F4 plan, F4-R). `{phone}` becomes the tel: link.
export const TITLES = {
  service: 'Choose a service',
  day: 'Choose a day',
  time: 'Choose a time',
  check: 'Check and book',
  dayWide: 'Choose a day and time',
}

export const COPY = {
  step: (n, of) => `Step ${n} of ${of}`,
  back: 'Back',
  payment: 'Payment is taken at the salon at your appointment.',
  noServices: 'No services are open for online booking. Please call {phone}.',
  unknownService: "That service isn't available online. Please choose another.",
  change: 'Change',
  // Pricing part 1, the group list (round 3, 12-website-copy)
  from: (price) => `from ${price}`,
  consultationFirst: 'consultation first',
  startsWithConsultation: 'Starts with a consultation',
  notSureWhich: 'Not sure which one?',
  bookConsultation: (price) => `Book a consultation, ${price}`,
  multi: 'More than one service',
  multiLine: 'One consultation; Teion plans and books the visit',
  notSure: 'Not sure what you need',
  notSureLine: (minutes, price) => `A ${minutes}-minute consultation, ${price}`,
  priceFoot: 'Prices can go up on the day, depending on your hair. You pay at the salon.',
}

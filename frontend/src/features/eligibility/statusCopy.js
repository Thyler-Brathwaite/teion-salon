// The words for every eligibility answer (12 §5; F3-E, F3-F, F3-G). `{phone}` becomes the salon's tel: link.
// The reason comes only from GET /me; nothing here works it out from status or tier.
import { formatLongDate, formatWindowOpens } from '../../lib/salonTime.js'
import { SITE } from '../../seo/site.js'

export const BOOK_TITLE = 'Book an appointment'
export const BOOKING_PLACEHOLDER = 'Online booking opens soon. To book now, call {phone}.'

export const COPY = {
  pendingItem: 'Teion is reviewing your details',
  pendingSent: (date) => `Sent ${date}. You'll see the result here, and we'll contact you when you're approved.`,
  pendingUndated: "You'll see the result here, and we'll contact you when you're approved.",
  waitTitle: 'While you wait',
  waitServices: 'Look through the services and prices.',
  waitCall: 'Questions? Call {phone}.',
  rejected: "Online booking isn't available for your account. If you have questions, please call {phone}.",
  suspended: 'Online booking is paused for your account. Please call {phone}.',
  windowOpens: (when) =>
    `Welcome! New-client bookings open on ${when} (Trinidad time). You can join the standby list in the meantime.`,
  windowUnset: "Welcome! The next new-client booking period hasn't been set yet. Please check back soon, or call {phone}.",
  limitUpcoming: (max) =>
    `You have ${max} upcoming appointments, the most you can hold at once. You can book again after one of them.`,
  used: (count, max) => `${count} of ${max} used`,
  periodFull: 'All new-client places in this period are taken. Questions? Call {phone}.',
  noApplication: 'Tell us about you to book your first appointment.',
  unknown: "Online booking isn't available right now. Please call {phone}.",
}

const STANDBY = { label: 'Join the standby list', to: '/account/standby' }

// { title, item?, text, used?, link?, pending? } for a /me answer that cannot book; null when it can.
export function statusFor(me) {
  const { client, eligibility } = me
  if (eligibility.canBook) return null
  switch (eligibility.reason) {
    case 'NO_APPLICATION':
      return { title: BOOK_TITLE, text: COPY.noApplication, link: { label: 'Send my details', to: '/apply' } }
    case 'PENDING': {
      const sent = client?.application?.submittedAt
      return {
        title: client?.firstName ? `Thanks, ${client.firstName}` : 'Thanks for applying',
        item: COPY.pendingItem,
        text: sent ? COPY.pendingSent(formatLongDate(sent, SITE.timezone)) : COPY.pendingUndated,
        pending: true,
      }
    }
    case 'REJECTED':
      return { title: BOOK_TITLE, text: COPY.rejected }
    case 'SUSPENDED':
      return { title: BOOK_TITLE, text: COPY.suspended }
    case 'NEW_CLIENT_WINDOW_CLOSED':
      return eligibility.nextWindowOpensAt
        ? {
            title: BOOK_TITLE,
            text: COPY.windowOpens(formatWindowOpens(eligibility.nextWindowOpensAt, SITE.timezone)),
            link: STANDBY,
          }
        : { title: BOOK_TITLE, text: COPY.windowUnset, link: STANDBY }
    case 'LIMIT_REACHED':
      // A full new-client period also answers LIMIT_REACHED, with room left on the client's own cap (Review Focus 1)
      return eligibility.upcomingCount >= eligibility.maxUpcoming
        ? {
            title: BOOK_TITLE,
            text: COPY.limitUpcoming(eligibility.maxUpcoming),
            used: COPY.used(eligibility.upcomingCount, eligibility.maxUpcoming),
            link: { label: 'See my appointments', to: '/account/appointments' },
          }
        : { title: BOOK_TITLE, text: COPY.periodFull }
    default:
      return { title: BOOK_TITLE, text: COPY.unknown }
  }
}

// The text as a reader sees it, phone number included.
export const plain = (text) => text.replaceAll('{phone}', SITE.phoneDisplay)

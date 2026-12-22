import { DateTime } from 'luxon';
import { forLabel, hairLabel, priceLabel, servicesLabel } from './serviceText.js';
import { SALON_PROFILE } from './settings.js';
import { escapeHtml, frameEmail } from './emailFrame.js';

export { escapeHtml };

// Pure email rendering: each builder returns its parts; emailFrame.js gives them the salon's look.

const SALON_ZONE = 'America/Port_of_Spain';

export function formatSalonTime(date, zone) {
  const label = zone === SALON_ZONE ? 'Trinidad time' : zone;
  const formatted = DateTime.fromJSDate(date, { zone }).setLocale('en').toFormat('cccc d LLLL yyyy, h:mm a');
  return `${formatted} (${label})`;
}

const fullName = (client) =>
  client.anonymizedAt ? 'Deleted client' : `${client.firstName} ${client.lastName}`.trim();

// Subjects are single-line: drop CR, LF and other control characters.
// oxlint-disable-next-line no-control-regex -- stripping control characters is the point
const oneLine = (value) => String(value).replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/ {2,}/g, ' ').trim();

const row = (label, value) => ({ label, value });
const hi = (client) => `Hi ${client.firstName},`;
const MAP_BUTTON = { label: 'Open the map', href: SALON_PROFILE.mapUrl };
const WHERE = `${SALON_PROFILE.address.line}, ${SALON_PROFILE.address.locality}`;

// What an approved client can do now, in the site's own words (statusCopy.js). Null: nothing to promise.
function bookingLine(eligibility, zone) {
  if (eligibility?.canBook) return 'You can now book online.';
  if (eligibility?.reason === 'NEW_CLIENT_WINDOW_CLOSED') {
    const opens = eligibility.nextWindowOpensAt
      ? `New-client bookings open on ${formatSalonTime(eligibility.nextWindowOpensAt, zone)}.`
      : "The next new-client booking period hasn't been set yet. Please check back soon.";
    return `${opens} You can join the standby list in the meantime.`;
  }
  if (eligibility?.reason === 'LIMIT_REACHED') return 'All new-client places in this period are taken.';
  return null;
}

// Each builder returns { subject, heading, greeting?, intro, rows, button?, after?, footer, callLine? }
// (plan 2026-11-27-email-look, R-B and its Copy table). Empty rows and lines are dropped by the frame.
const BUILDERS = {
  'appointment.created:client': ({ appointment, client, zone }) => ({
    subject: 'Your appointment is booked',
    heading: "You're booked",
    greeting: hi(client),
    intro: 'Your appointment is booked.',
    rows: [
      row('Service', servicesLabel(appointment)),
      row('When', formatSalonTime(appointment.startAt, zone)),
      row('Price', priceLabel(appointment)),
      row('Where', WHERE),
    ],
    button: MAP_BUTTON,
    footer: 'client',
    callLine: 'Need to change it?',
  }),
  'appointment.created:owner': ({ appointment, client, zone }) => ({
    subject: oneLine(`New booking: ${fullName(client)}`),
    heading: 'New booking',
    intro: 'A new appointment was booked.',
    rows: [
      row('Client', fullName(client)),
      row('Service', servicesLabel(appointment)),
      // Owner only, like the note
      row('For', forLabel(appointment.consultFor)),
      row('Hair', hairLabel(appointment.hair)),
      row('When', formatSalonTime(appointment.startAt, zone)),
      // Owner only: the client's email never repeats it
      row("Client's note", appointment.clientNotes),
    ],
    footer: 'owner',
  }),
  'appointment.cancelled:client': ({ appointment, client, salonPhone, zone }) => ({
    subject: 'Your appointment was cancelled',
    heading: 'Appointment cancelled',
    greeting: hi(client),
    intro: 'Your appointment was cancelled.',
    rows: [row('Service', servicesLabel(appointment)), row('When', formatSalonTime(appointment.startAt, zone))],
    // Follow-up D: closed by the owner, so the client knows why and what to do
    after: [
      appointment.cancellation?.cause === 'closure'
        ? `Teion's Salon is closed at that time. ${salonPhone ? `Call ${salonPhone} or book` : 'Book'} another time online.`
        : null,
    ],
    footer: 'client',
    callLine: 'Questions?',
  }),
  'appointment.cancelled:owner': ({ appointment, client, zone }) => ({
    subject: oneLine(`Cancelled: ${fullName(client)}`),
    heading: 'Cancelled',
    intro: 'An appointment was cancelled.',
    rows: [
      row('Client', fullName(client)),
      row('Service', servicesLabel(appointment)),
      row('When', formatSalonTime(appointment.startAt, zone)),
      row('Reason', appointment.cancellation?.reason || 'Not given'),
    ],
    footer: 'owner',
  }),
  'appointment.rescheduled:client': ({ appointment, client, zone }) => ({
    subject: 'Your appointment has moved',
    heading: 'Your new time',
    greeting: hi(client),
    intro: 'Your appointment has moved to a new time.',
    rows: [
      row('Service', servicesLabel(appointment)),
      row('New time', formatSalonTime(appointment.startAt, zone)),
      row('Where', WHERE),
    ],
    button: MAP_BUTTON,
    footer: 'client',
    callLine: 'Need to change it?',
  }),
  'appointment.rescheduled:owner': ({ appointment, client, zone }) => ({
    subject: oneLine(`Moved: ${fullName(client)}`),
    heading: 'Moved',
    intro: 'An appointment was moved.',
    rows: [
      row('Client', fullName(client)),
      row('Service', servicesLabel(appointment)),
      row('New time', formatSalonTime(appointment.startAt, zone)),
    ],
    footer: 'owner',
  }),
  // Reminders plan (R-E): the day before the visit; clients only. Its card already says how to call,
  // so the footer has no call line (email-look R-E).
  'appointment.reminder:client': ({ appointment, client, salonPhone, zone }) => ({
    subject: `Reminder: your appointment tomorrow at ${DateTime.fromJSDate(appointment.startAt, { zone }).setLocale('en').toFormat('h:mm a')}`,
    heading: 'See you tomorrow',
    greeting: hi(client),
    intro: 'This is a reminder of your appointment tomorrow.',
    rows: [
      row('Service', servicesLabel(appointment)),
      row('When', formatSalonTime(appointment.startAt, zone)),
      row('Where', `${SALON_PROFILE.name}, ${WHERE}`),
    ],
    after: [
      salonPhone ? `Can't make it? Call ${salonPhone} so someone else can have the time.` : "Can't make it? Please let us know so someone else can have the time.",
    ],
    button: MAP_BUTTON,
    footer: 'client',
  }),
  'client.application_received:owner': ({ client }) => ({
    subject: oneLine(`New client application: ${fullName(client)}`),
    heading: 'New application',
    intro: 'A new client has applied.',
    rows: [row('Name', fullName(client)), row('Phone', client.phone)],
    footer: 'owner',
  }),
  'client.approved:client': ({ client, eligibility, zone }) => ({
    subject: eligibility?.canBook ? 'You can now book online' : 'Your application was approved',
    heading: "You're approved",
    greeting: hi(client),
    intro: ['Your application was approved.', bookingLine(eligibility, zone)].filter(Boolean).join(' '),
    footer: 'client',
    callLine: 'Questions?',
  }),
  'client.rejected:client': ({ client }) => ({
    subject: 'About your application',
    heading: 'About your application',
    greeting: hi(client),
    intro: 'We are unable to approve your online booking application at this time.',
    footer: 'client',
    callLine: 'Questions?',
  }),
};

// eligibility: only the approval email uses it (eligibilityOf, worked out when it is sent)
export function renderEmail({ eventType, recipientKind, appointment, client, eligibility = null, salonPhone, zone, assetBaseUrl = null }) {
  const build = BUILDERS[`${eventType}:${recipientKind}`];
  if (!build) throw new Error(`No email template for ${eventType} to ${recipientKind}`);
  const { subject, ...parts } = build({ appointment, client, eligibility, salonPhone, zone });
  return { subject, ...frameEmail(parts, { subject, salonPhone, assetBaseUrl }) };
}

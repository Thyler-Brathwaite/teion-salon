// Writes all ten emails (the approval in each of its forms) as HTML files to backend/.email-preview/ (git-ignored), for looking at
// without sending (plan 2026-11-27-email-look, R-H).
//   npm run preview:emails                      the gold text logo
//   npm run preview:emails -- --base-url <url>  the hosted logo from <url>/email/logo.png
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderEmail, escapeHtml } from '../src/domain/emailTemplates.js';

const args = process.argv.slice(2);
const at = args.indexOf('--base-url');
const assetBaseUrl = at >= 0 && args[at + 1] ? args[at + 1].replace(/\/+$/, '') : null;
const out = fileURLToPath(new URL('../.email-preview/', import.meta.url));

// Sample data obeys the booking rules: a Thursday visit inside opening hours, booked ahead.
const zone = 'America/Port_of_Spain';
const salonPhone = '(868) 752-3174';
const client = { firstName: 'Ria', lastName: 'Baptiste', phone: '868-555-0123', email: 'ria@example.com', anonymizedAt: null };
const visit = {
  startAt: new Date('2026-12-03T15:00:00Z'), // Thu 3 Dec, 11:00 AM Trinidad time
  timezone: zone,
  status: 'confirmed',
  service: { name: 'Silk press', durationMinutes: 90, priceCents: 30000, priceType: 'fixed', currency: 'TTD' },
  cancellation: null,
};
const consultation = {
  ...visit,
  service: { name: 'Consultation', durationMinutes: 30, priceCents: 15000, priceType: 'fixed', currency: 'TTD', kind: 'consultation' },
  consultFor: { groups: ['colour', 'keratin'], oneVisit: 'yes' },
  hair: { length: 'long', thickness: 'thick' },
  clientNotes: 'I would like to go copper before Christmas.',
};

const EMAILS = [
  ['booked', 'appointment.created', 'client', visit],
  ['cancelled', 'appointment.cancelled', 'client', { ...visit, status: 'cancelled', cancellation: { reason: 'Changed plans' } }],
  ['cancelled-closure', 'appointment.cancelled', 'client', { ...visit, status: 'cancelled', cancellation: { reason: 'Salon closed', cause: 'closure' } }],
  ['moved', 'appointment.rescheduled', 'client', visit],
  ['reminder', 'appointment.reminder', 'client', visit],
  ['approved', 'client.approved', 'client', null, { canBook: true }],
  ['approved-opens-later', 'client.approved', 'client', null, { canBook: false, reason: 'NEW_CLIENT_WINDOW_CLOSED', nextWindowOpensAt: new Date('2026-12-07T13:00:00Z') }], // Mon 7 Dec, 9:00 AM
  ['approved-no-period-set', 'client.approved', 'client', null, { canBook: false, reason: 'NEW_CLIENT_WINDOW_CLOSED', nextWindowOpensAt: null }],
  ['approved-period-full', 'client.approved', 'client', null, { canBook: false, reason: 'LIMIT_REACHED' }],
  ['turned-down', 'client.rejected', 'client', null],
  ['teion-new-booking', 'appointment.created', 'owner', consultation],
  ['teion-cancelled', 'appointment.cancelled', 'owner', { ...visit, status: 'cancelled', cancellation: { reason: 'Changed plans' } }],
  ['teion-moved', 'appointment.rescheduled', 'owner', visit],
  ['teion-new-application', 'client.application_received', 'owner', null],
];

mkdirSync(out, { recursive: true });
const links = [];
for (const [name, eventType, recipientKind, appointment, eligibility] of EMAILS) {
  const mail = renderEmail({ eventType, recipientKind, appointment, client, eligibility, salonPhone, zone, assetBaseUrl });
  writeFileSync(`${out}${name}.html`, mail.html);
  writeFileSync(`${out}${name}.txt`, `Subject: ${mail.subject}\n\n${mail.text}\n`);
  links.push(`<li><a href="${name}.html">${escapeHtml(mail.subject)}</a> (<a href="${name}.txt">text</a>)</li>`);
}
writeFileSync(`${out}index.html`, `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><title>Email preview</title><h1>Email preview</h1><ul>${links.join('')}</ul></html>\n`);
console.log(`Wrote ${EMAILS.length} emails to ${out}${assetBaseUrl ? ` (logo from ${assetBaseUrl})` : ' (text logo)'}`);

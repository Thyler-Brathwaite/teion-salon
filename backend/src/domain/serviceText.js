import { GROUP_NAMES } from './serviceGroups.js';

// Pricing part 1 (Task 7): the services, price, "For" and "Hair" lines of the
// emails. Plain text; the templates escape it for HTML.

const servicesOf = (appointment) => [appointment.service, ...(appointment.extraServices ?? [])].filter(Boolean);

// TTD 1,120 (P1-E): whole dollars group thousands; cents only when there are any
export function formatMoney(cents, currency = 'TTD') {
  const amount = cents / 100;
  const digits = Number.isInteger(amount) ? 0 : 2;
  return `${currency} ${amount.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

export function servicesLabel(appointment) {
  return servicesOf(appointment)
    .map((s) => s.name)
    .join(' + ');
}

// "From TTD 1,120, paid at the salon"; "+ price at consultation" when one is priced
// there; "Price at consultation" when all are; null when there is no price at all.
export function priceLabel(appointment) {
  const services = servicesOf(appointment);
  const atConsultation = services.some((s) => s.priceType === 'consultation');
  const priced = services.filter((s) => s.priceType !== 'consultation' && typeof s.priceCents === 'number');
  if (priced.length === 0) return atConsultation ? 'Price at consultation' : null;
  const total = priced.reduce((sum, s) => sum + s.priceCents, 0);
  const from = priced.some((s) => s.priceType === 'from') || atConsultation ? 'From ' : '';
  return `${from}${formatMoney(total, priced[0].currency ?? 'TTD')}${atConsultation ? ' + price at consultation' : ''}, paid at the salon`;
}

const ONE_VISIT = { yes: ', in one visit', separate: ', in separate visits', not_sure: ', not sure about one visit' };

export function forLabel(consultFor) {
  if (!consultFor) return null;
  const groups = consultFor.groups ?? [];
  if (groups.length === 0) return 'Not sure yet';
  return `${groups.map((g) => GROUP_NAMES[g] ?? g).join(' + ')}${ONE_VISIT[consultFor.oneVisit] ?? ''}`;
}

export function hairLabel(hair) {
  if (!hair) return null;
  const parts = [];
  if (hair.length) parts.push(`${hair.length} length`);
  if (hair.thickness) parts.push(hair.thickness === 'not_sure' ? 'thickness not sure' : hair.thickness);
  if (hair.bundles) parts.push(hair.bundles >= 6 ? '6 or more bundles' : `${hair.bundles} bundles`);
  if (parts.length === 0) return null;
  const text = parts.join(', ');
  return text[0].toUpperCase() + text.slice(1);
}

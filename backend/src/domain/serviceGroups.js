import { domainError } from './domainErrors.js';

// Pricing part 1: Teion's service groups and the hair questions (design §7, plan P1-H).

export const SERVICE_GROUPS = ['extensions', 'colour', 'relaxer', 'keratin', 'cutting', 'pixie', 'weddings'];

export const GROUP_NAMES = {
  extensions: 'Hair extensions',
  colour: 'Colour',
  relaxer: 'Relaxer',
  keratin: 'Keratin',
  cutting: 'Cutting',
  pixie: 'Pixie cut and relaxer',
  weddings: 'Weddings',
};

export const PRICE_TYPES = ['fixed', 'from', 'consultation'];
export const CONSULTATION_LEVELS = ['none', 'recommended', 'required'];

// Allowed answers per question; bundles 6 means "6 or more"
export const HAIR_QUESTIONS = {
  length: ['short', 'medium', 'long'],
  thickness: ['fine', 'medium', 'thick', 'not_sure'],
  bundles: [3, 4, 5, 6],
};
export const QUESTION_KEYS = Object.keys(HAIR_QUESTIONS);

// P1-F: a client can't book (or join standby for) a service Teion books after a
// consultation. Owner bookings skip it; it can't be overridden.
export function consultationRefusal({ service, salonPhone }) {
  if (service?.consultation !== 'required') return null;
  return domainError('CONSULTATION_REQUIRED', { group: service.group ?? null, phone: salonPhone ?? null });
}

const answerError = (path, message) => domainError('VALIDATION_FAILED', { fields: [{ location: 'body', path, message }] });

// P1-G/P1-H, inside the booking transaction once the services are read. A client
// answers every question the service asks and only those; the owner may leave
// them out. consultFor belongs to consultations only, and a service it names must
// be in one of the ticked groups. Throws VALIDATION_FAILED; returns nothing.
export function checkAnswers({ service, hair, consultFor, forService = null, actor }) {
  const asked = service.questions ?? [];
  for (const key of Object.keys(hair ?? {})) {
    if (!asked.includes(key)) throw answerError(`hair.${key}`, 'This service does not ask this question');
  }
  if (actor !== 'owner') {
    for (const key of asked) {
      if (hair?.[key] === undefined) throw answerError(`hair.${key}`, 'Choose one.');
    }
  }
  if (consultFor) {
    if (service.kind !== 'consultation') throw answerError('consultFor', 'Only a consultation says what it is for');
    if (consultFor.serviceId && (!forService || !consultFor.groups.includes(forService.group))) {
      throw answerError('consultFor.serviceId', "The service must be in one of the ticked groups");
    }
  }
}

// P1-I: Teion's booking of 1–4 services as one block. Without a length he sets,
// the block holds the sum of the services' (longest) times; the gap after is the
// largest of their gaps, grown until the block ends on the 15-minute grid (the
// consultation's 20 minutes would otherwise put it off). The engine takes this
// like any one service.
const GRID_MINUTES = 15;
export function combine(services, lengthMinutes = null) {
  const durationMinutes = lengthMinutes ?? services.reduce((sum, s) => sum + s.durationMinutes, 0);
  const gap = Math.max(...services.map((s) => s.bufferAfterMinutes));
  const blockMinutes = Math.ceil((durationMinutes + gap) / GRID_MINUTES) * GRID_MINUTES;
  return { durationMinutes, bufferAfterMinutes: blockMinutes - durationMinutes };
}

// The services as one, for the rules: the first's identity, the combined length,
// unavailable if any is, and every question any of them asks.
export function combinedService(services, lengthMinutes = null) {
  const [first] = services;
  const available = services.every((s) => s.active && !s.archivedAt);
  return {
    ...first,
    active: available,
    archivedAt: available ? null : first.archivedAt ?? true,
    ...combine(services, lengthMinutes),
    questions: [...new Set(services.flatMap((s) => s.questions ?? []))],
  };
}

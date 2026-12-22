import { z } from 'zod';
import { HAIR_QUESTIONS, SERVICE_GROUPS } from '../domain/serviceGroups.js';

// Shared request types (04 §8)
export const Id = z.string().regex(/^[0-9a-f]{24}$/i, 'must be an id');
// ISO-8601 with Z or an offset; parsed to a Date
export const Instant = z.iso.datetime({ offset: true }).transform((value) => new Date(value));

// Trimmed, at most n characters, no control characters; may be empty, for
// notes the owner can clear
export const ClearableText = (n) =>
  z
    .string()
    .trim()
    .max(n)
    .regex(/^[^\p{Cc}]*$/u, 'must not contain control characters');

// Trimmed, 1..n characters, no control characters (04 §8)
export const Text = (n) => ClearableText(n).min(1);

// Trinidad & Tobago numbers to E.164. Anything unrecognised is invalid.
export const Phone = z
  .string()
  .transform((value, ctx) => {
    const compact = value.replace(/[\s\-().]/g, '');
    let phone = null;
    if (/^\d{7}$/.test(compact)) phone = `+1868${compact}`;
    else if (/^868\d{7}$/.test(compact)) phone = `+1${compact}`;
    else if (/^1868\d{7}$/.test(compact)) phone = `+${compact}`;
    else if (/^\+\d{8,15}$/.test(compact)) phone = compact;
    if (!phone) ctx.addIssue({ code: 'custom', message: 'must be a valid phone number' });
    return phone;
  });

// YYYY-MM-DD and a real calendar date (zod checks month lengths and leap years)
export const LocalDate = z.iso.date('must be a real date as YYYY-MM-DD');

// The part of the day a standby client prefers (step D, idea 18); morning is before 12:00 salon time
export const PartOfDay = z.enum(['morning', 'afternoon', 'any']);

export const Limit = z.coerce.number().int().min(1).max(100).default(20);
export const Cursor = z.string().max(512);
export const Search = z.string().trim().max(50);

// Appointment history query (04 §8). from/to are salon-local days, inclusive;
// a range is at most 366 days.
const dayNumber = (value) => Date.parse(`${value}T00:00:00Z`) / 86_400_000;
export const HistoryQuery = z
  .strictObject({
    scope: z.enum(['upcoming', 'past']),
    from: LocalDate.optional(),
    to: LocalDate.optional(),
    status: z.enum(['confirmed', 'cancelled', 'completed', 'no_show']).optional(),
    limit: Limit,
    cursor: Cursor.optional(),
  })
  .superRefine((query, ctx) => {
    if (!query.from || !query.to) return;
    const days = dayNumber(query.to) - dayNumber(query.from) + 1;
    if (days < 1) ctx.addIssue({ code: 'custom', path: ['to'], message: 'must not be before from' });
    else if (days > 366) ctx.addIssue({ code: 'custom', path: ['to'], message: 'the range must be at most 366 days' });
  });

// Owner appointments list (B6B-B). from/to are salon-local days, inclusive, on startAt; both optional; a
// range is at most 366 days. sort: latest appointment first (default), time order, or most recently booked.
export const AdminAppointmentsQuery = z
  .strictObject({
    from: LocalDate.optional(),
    to: LocalDate.optional(),
    status: z.enum(['confirmed', 'cancelled', 'completed', 'no_show']).optional(),
    serviceId: Id.optional(),
    clientId: Id.optional(),
    q: Search.optional(),
    sort: z.enum(['start_desc', 'start_asc', 'booked_desc']).default('start_desc'),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: Cursor.optional(),
  })
  .superRefine((query, ctx) => {
    if (!query.from || !query.to) return;
    const days = dayNumber(query.to) - dayNumber(query.from) + 1;
    if (days < 1) ctx.addIssue({ code: 'custom', path: ['to'], message: 'must not be before from' });
    else if (days > 366) ctx.addIssue({ code: 'custom', path: ['to'], message: 'the range must be at most 366 days' });
  });

// Pricing part 1 (P1-G, P1-H): the shapes only; which answers a service needs is
// checked in the booking transaction (checkAnswers).
export const HairAnswers = z.strictObject({
  length: z.enum(HAIR_QUESTIONS.length).optional(),
  thickness: z.enum(HAIR_QUESTIONS.thickness).optional(),
  bundles: z.union(HAIR_QUESTIONS.bundles.map((n) => z.literal(n))).optional(),
});

export const ConsultFor = z
  .strictObject({
    groups: z.array(z.enum(SERVICE_GROUPS)).max(SERVICE_GROUPS.length),
    serviceId: Id.optional(),
    oneVisit: z.enum(['yes', 'separate', 'not_sure']).optional(),
  })
  .superRefine((value, ctx) => {
    if (new Set(value.groups).size !== value.groups.length) ctx.addIssue({ code: 'custom', path: ['groups'], message: 'Each group can be ticked once' });
    if (value.groups.length >= 2 && !value.oneVisit) ctx.addIssue({ code: 'custom', path: ['oneVisit'], message: 'Say whether it is one visit' });
    if (value.groups.length < 2 && value.oneVisit) ctx.addIssue({ code: 'custom', path: ['oneVisit'], message: 'Only for two or more groups' });
  });

// P1-I: Teion's 1–4 services (no repeats) and the length he sets
export const ServiceIds = z
  .array(Id)
  .min(1)
  .max(4)
  .refine((list) => new Set(list).size === list.length, 'Each service can be chosen once');
export const LengthMinutes = z.number().int().min(15).max(720).multipleOf(15);

// One of serviceId (one service, as before) or serviceIds
export function oneOfServiceIdOrIds(value, ctx) {
  const given = Number(value.serviceId !== undefined) + Number(value.serviceIds !== undefined);
  if (given !== 1) ctx.addIssue({ code: 'custom', path: ['serviceIds'], message: 'Send serviceId or serviceIds' });
}

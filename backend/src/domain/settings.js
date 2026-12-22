// Seed values (02 §2.3, §2.6). Placeholders until Teion decides: notice,
// increment, buffer and hold length.
export const DEFAULT_BOOKING_SETTINGS = {
  slotGranularityMinutes: 15,
  startIncrementMinutes: 30,
  minNoticeMinutes: 720,
  horizonMonths: 3,
  maxUpcomingPerClient: 3,
  defaultBufferMinutes: 15,
  cancellationPolicy: { afterBookingHours: 48, beforeAppointmentHours: 48, lateBehavior: 'block' },
  standbyRemoveBeforeHours: 48,
  maxActiveStandbyPerClient: 3,
  ownerHoldMinutes: 20,
  salonPhone: '(868) 752-3174',
  // Reminders plan (R-F): the day-before reminder email; a document without it reads as on
  remindersEnabled: true,
  version: 1,
};

// Reminders go from this salon-local time on the day before the visit (design: stored, not shown)
export const REMINDER_LOCAL_TIME = '10:00';

const EXT_NOTE = 'Each bundle after 3: +TTD 100. Colour, cutting and updos cost extra.';
const COLOUR_NOTE = 'Toning and cellophane are extra when needed.';

// One row of Teion's list (pricing part 1 plan, "The seed"). Prices in TTD cents;
// null when priced at the consultation.
const row = (slug, name, group, priceType, priceCents, durationMinutes, shortestMinutes, consultation, questions, extrasNote, description, { kind = 'service', bufferAfterMinutes = 15 } = {}) => ({
  slug,
  name,
  description,
  group,
  kind,
  priceType,
  priceCents,
  currency: 'TTD',
  durationMinutes,
  shortestMinutes,
  bufferAfterMinutes,
  consultation,
  questions,
  extrasNote,
  active: true,
  archivedAt: null,
  version: 1,
});

// Teion's services (01 §3.40, §3.41). "required" means Teion books it after a
// consultation (P1-P). displayOrder is the table order.
export const SALON_SERVICES = [
  row('sew-in-leave-out', 'Sew-in with leave-out', 'extensions', 'from', 70000, 120, null, 'none', ['bundles'], EXT_NOTE, 'A sew-in with your own hair left out to blend. 3 bundles included.'),
  row('closure-installation', 'Closure installation', 'extensions', 'from', 80000, 120, null, 'none', ['bundles'], EXT_NOTE, 'A 4×4 or 5×5 closure, glueless or glued, installed and styled. 3 bundles included.'),
  row('frontal-installation', 'Frontal installation', 'extensions', 'from', 90000, 150, null, 'none', ['bundles'], EXT_NOTE, 'A 13×4 or 13×6 frontal, installed and styled. 3 bundles included.'),
  row('wig-installation', 'Wig installation', 'extensions', 'from', 60000, 120, null, 'none', [], 'Colour, cutting and updos cost extra.', 'Your wig fitted, installed and styled.'),
  row('roots-touch-up', 'Roots touch-up', 'colour', 'from', 35000, 180, 120, 'required', ['thickness'], COLOUR_NOTE, 'Colour on your new growth. The time depends on how much has grown.'),
  row('colour-short', 'Short hair colour', 'colour', 'from', 42000, 180, 120, 'required', ['thickness'], COLOUR_NOTE, 'One flat colour, no highlights or bleaching, with a full blow-dry and light finish.'),
  row('colour-medium-long', 'Medium to long hair colour', 'colour', 'from', 52000, 180, 120, 'required', ['length', 'thickness'], COLOUR_NOTE, 'One flat colour, no highlights or bleaching, with a full blow-dry and light finish.'),
  row('highlights-crown', 'Highlights, crown only', 'colour', 'from', 35000, 180, 120, 'required', ['length', 'thickness'], COLOUR_NOTE, 'Highlights on the crown. The price varies with length.'),
  row('highlights-half', 'Highlights, half head', 'colour', 'from', 45000, 180, 120, 'required', ['length', 'thickness'], COLOUR_NOTE, 'The price varies with length and thickness.'),
  row('highlights-full', 'Highlights, full head', 'colour', 'from', 65000, 180, 120, 'required', ['length', 'thickness'], COLOUR_NOTE, 'The price varies with length, thickness and the size of the highlights.'),
  row('balayage', 'Balayage', 'colour', 'consultation', null, 360, 240, 'required', ['length', 'thickness'], '', 'Hand-painted, blended colour, priced at your consultation.'),
  row('grey-blending', 'Grey blending', 'colour', 'consultation', null, 360, 240, 'required', ['length', 'thickness'], '', 'Grey blended softly into your colour, priced at your consultation.'),
  row('relaxer-root-touch-up', 'Relaxer root touch-up', 'relaxer', 'from', 42000, 120, null, 'recommended', [], '', 'A relaxer on your new growth, any length.'),
  row('virgin-relaxer', 'Virgin relaxer', 'relaxer', 'consultation', null, 120, null, 'required', ['length', 'thickness'], '', 'A first relaxer on hair that has never been relaxed.'),
  row('keratin-root-touch-up', 'Keratin root touch-up', 'keratin', 'from', 90000, 240, 180, 'recommended', ['thickness'], '', 'Keratin on your new growth.'),
  row('keratin-medium', 'Keratin, medium length', 'keratin', 'from', 150000, 240, 180, 'recommended', ['thickness'], '', 'The price varies with thickness.'),
  row('keratin-full', 'Keratin, full head', 'keratin', 'consultation', null, 240, 180, 'required', ['length', 'thickness'], '', 'Priced at your consultation.'),
  row('cut-short', 'Short cut and style', 'cutting', 'from', 25000, 120, 60, 'none', [], '', 'A cut and style for short hair.'),
  row('cut-medium-long', 'Medium to long cut', 'cutting', 'from', 35000, 120, 60, 'none', ['length'], '', 'A cut and style for medium to long hair.'),
  row('pixie-relaxer', 'Pixie cut and relaxer', 'pixie', 'from', 48000, 240, 180, 'recommended', [], '', 'A pixie cut with a relaxer.'),
  row('pixie-relaxer-colour', 'Pixie cut, relaxer and colour', 'pixie', 'from', 68000, 240, 180, 'required', [], '', 'A pixie cut with a relaxer and colour.'),
  row('wedding-salon', 'Wedding styling at the salon', 'weddings', 'from', 52000, 90, 45, 'required', [], 'Each extra person or service is extra.', 'Bridal styling at the salon, after your consultation.'),
  row('wedding-home', 'Wedding styling at your home', 'weddings', 'from', 180000, 240, null, 'required', [], 'The price depends on location. Each extra person or service is extra.', 'Bridal styling at your home, after your consultation.'),
  // 20 minutes on the client's screen; the 10-minute gap ends the block on the 15-minute grid (P1-C)
  row('consultation', 'Consultation', null, 'fixed', 15000, 20, null, 'none', [], '', '20 minutes with Teion to plan your hair and get a firm price.', { kind: 'consultation', bufferAfterMinutes: 10 }),
].map((service, index) => ({ ...service, displayOrder: index + 1 }));

// The salon's public details for GET /salon (OD-30). The phone comes from the
// booking settings, which the owner can edit.
export const SALON_PROFILE = {
  name: "Teion's Salon",
  address: { line: 'Goodwill Road', locality: 'Enterprise', country: 'TT', plusCode: 'GJF6+9HQ' },
  mapUrl: 'https://maps.app.goo.gl/PpqTd7K4U2S6NG2x9',
};

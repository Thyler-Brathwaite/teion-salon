// GET /services body (04 §9; backend toPublicService over PLACEHOLDER_SERVICES). Prices are TTD cents.
const svc = (slug, name, description, durationMinutes, priceCents, kind = 'service') => ({
  id: `svc-${slug}`,
  kind,
  name,
  description,
  durationMinutes,
  priceCents,
  currency: 'TTD',
})

export function servicesFixture() {
  return {
    data: [
      svc('hair-styling', 'Hair Styling', "We'll help you achieve the look you're after.", 60, 25000),
      svc('wig-installation', 'Wig Installation', 'Professional wig installation and styling.', 120, 60000),
      svc('makeup', 'Makeup', 'Makeup services for special occasions.', 60, 30000),
      svc('hair-color', 'Hair Color', 'Refresh your look with professional hair colouring.', 120, 45000),
      svc('hair-care', 'Hair Care', 'Give your hair the care it deserves with all the essentials.', 45, 15000),
      svc('hair-makeover', 'Hair Makeovers', 'Transform your look with a personalized makeover.', 180, 80000),
      svc('consultation', 'Consultation', 'Not sure what you need? Plan your look with Teion.', 30, 0, 'consultation'),
    ],
  }
}

// The services body narrowed the way GET /services?kind=… does.
export function servicesOfKind(kind, body = servicesFixture()) {
  return kind ? { data: body.data.filter((s) => s.kind === kind) } : body
}

export function consultationOnly(body = servicesFixture()) {
  return servicesOfKind('consultation', body)
}

// Pricing part 1 (P1-L): Teion's list as GET /services returns it (backend SALON_SERVICES), ids svc-<slug>.
const EXT = 'Each bundle after 3: +TTD 100. Colour, cutting and updos cost extra.'
const COL = 'Toning and cellophane are extra when needed.'
const t = (slug, name, group, priceType, priceCents, durationMinutes, shortestMinutes, consultation, questions, extrasNote, description, kind = 'service') => ({
  id: `svc-${slug}`,
  kind,
  name,
  description,
  durationMinutes,
  priceCents,
  currency: 'TTD',
  group,
  shortestMinutes,
  priceType,
  consultation,
  questions,
  extrasNote,
})

export function teionServicesFixture() {
  return {
    data: [
      t('sew-in-leave-out', 'Sew-in with leave-out', 'extensions', 'from', 70000, 120, null, 'none', ['bundles'], EXT, 'A sew-in with your own hair left out to blend. 3 bundles included.'),
      t('closure-installation', 'Closure installation', 'extensions', 'from', 80000, 120, null, 'none', ['bundles'], EXT, 'A 4×4 or 5×5 closure, glueless or glued, installed and styled. 3 bundles included.'),
      t('frontal-installation', 'Frontal installation', 'extensions', 'from', 90000, 150, null, 'none', ['bundles'], EXT, 'A 13×4 or 13×6 frontal, installed and styled. 3 bundles included.'),
      t('wig-installation', 'Wig installation', 'extensions', 'from', 60000, 120, null, 'none', [], 'Colour, cutting and updos cost extra.', 'Your wig fitted, installed and styled.'),
      t('roots-touch-up', 'Roots touch-up', 'colour', 'from', 35000, 180, 120, 'required', ['thickness'], COL, 'Colour on your new growth. The time depends on how much has grown.'),
      t('colour-short', 'Short hair colour', 'colour', 'from', 42000, 180, 120, 'required', ['thickness'], COL, 'One flat colour, no highlights or bleaching, with a full blow-dry and light finish.'),
      t('colour-medium-long', 'Medium to long hair colour', 'colour', 'from', 52000, 180, 120, 'required', ['length', 'thickness'], COL, 'One flat colour, no highlights or bleaching, with a full blow-dry and light finish.'),
      t('highlights-crown', 'Highlights, crown only', 'colour', 'from', 35000, 180, 120, 'required', ['length', 'thickness'], COL, 'Highlights on the crown. The price varies with length.'),
      t('highlights-half', 'Highlights, half head', 'colour', 'from', 45000, 180, 120, 'required', ['length', 'thickness'], COL, 'The price varies with length and thickness.'),
      t('highlights-full', 'Highlights, full head', 'colour', 'from', 65000, 180, 120, 'required', ['length', 'thickness'], COL, 'The price varies with length, thickness and the size of the highlights.'),
      t('balayage', 'Balayage', 'colour', 'consultation', null, 360, 240, 'required', ['length', 'thickness'], '', 'Hand-painted, blended colour, priced at your consultation.'),
      t('grey-blending', 'Grey blending', 'colour', 'consultation', null, 360, 240, 'required', ['length', 'thickness'], '', 'Grey blended softly into your colour, priced at your consultation.'),
      t('relaxer-root-touch-up', 'Relaxer root touch-up', 'relaxer', 'from', 42000, 120, null, 'recommended', [], '', 'A relaxer on your new growth, any length.'),
      t('virgin-relaxer', 'Virgin relaxer', 'relaxer', 'consultation', null, 120, null, 'required', ['length', 'thickness'], '', 'A first relaxer on hair that has never been relaxed.'),
      t('keratin-root-touch-up', 'Keratin root touch-up', 'keratin', 'from', 90000, 240, 180, 'recommended', ['thickness'], '', 'Keratin on your new growth.'),
      t('keratin-medium', 'Keratin, medium length', 'keratin', 'from', 150000, 240, 180, 'recommended', ['thickness'], '', 'The price varies with thickness.'),
      t('keratin-full', 'Keratin, full head', 'keratin', 'consultation', null, 240, 180, 'required', ['length', 'thickness'], '', 'Priced at your consultation.'),
      t('cut-short', 'Short cut and style', 'cutting', 'from', 25000, 120, 60, 'none', [], '', 'A cut and style for short hair.'),
      t('cut-medium-long', 'Medium to long cut', 'cutting', 'from', 35000, 120, 60, 'none', ['length'], '', 'A cut and style for medium to long hair.'),
      t('pixie-relaxer', 'Pixie cut and relaxer', 'pixie', 'from', 48000, 240, 180, 'recommended', [], '', 'A pixie cut with a relaxer.'),
      t('pixie-relaxer-colour', 'Pixie cut, relaxer and colour', 'pixie', 'from', 68000, 240, 180, 'required', [], '', 'A pixie cut with a relaxer and colour.'),
      t('wedding-salon', 'Wedding styling at the salon', 'weddings', 'from', 52000, 90, 45, 'required', [], 'Each extra person or service is extra.', 'Bridal styling at the salon, after your consultation.'),
      t('wedding-home', 'Wedding styling at your home', 'weddings', 'from', 180000, 240, null, 'required', [], 'The price depends on location. Each extra person or service is extra.', 'Bridal styling at your home, after your consultation.'),
      t('consultation', 'Consultation', null, 'fixed', 15000, 20, null, 'none', [], '', '20 minutes with Teion to plan your hair and get a firm price.', 'consultation'),
    ],
  }
}

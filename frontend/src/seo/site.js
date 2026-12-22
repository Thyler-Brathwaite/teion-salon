// Salon facts for the page head, structured data and fallbacks. Services and hours on the page (the footer's too)
// come from the API; hoursSummary is the footer's fallback and, with openingHours, what search engines read.
export const SITE = {
  name: "Teion's Salon",
  alternateName: "Teion's Hair Salon",
  phoneDisplay: '(868) 752-3174',
  phoneHref: 'tel:+18687523174',
  telephone: '+1-868-752-3174',
  addressLine: 'Goodwill Road, Enterprise, Trinidad & Tobago',
  defaultTitle: "Teion's Salon",
  title: "Teion's Salon · Hair salon in Enterprise, Trinidad",
  description:
    'Hair styling, wig installs, colour and makeup by appointment with Teion in Enterprise, Chaguanas. Book online or call (868) 752-3174.',
  consultationTitle: "Book a hair consultation · Teion's Salon",
  consultationDescription:
    'Not sure what you need? Book a 30-minute consultation with Teion in Enterprise, Trinidad, to plan your next look.',
  privacyTitle: "Privacy · Teion's Salon",
  privacyDescription: "How Teion's Salon keeps and uses your name, phone number, email and booking details.",
  // Every customer date is shown in the salon's zone (09 §15).
  timezone: 'America/Port_of_Spain',
  // The public address of the site, set at build time (no trailing slash).
  url: (import.meta.env?.VITE_SITE_URL ?? '').replace(/\/+$/, ''),
  address: { street: 'Goodwill Road', locality: 'Enterprise', region: 'Chaguanas', country: 'TT' },
  plusCode: 'GJF6+9HQ Enterprise',
  geo: { lat: 10.5234745, lng: -61.3885123 },
  mapUrl: 'https://maps.app.goo.gl/PpqTd7K4U2S6NG2x9',
  facebookUrl: 'https://www.facebook.com/p/Teions-Hair-Salon-100057228619113/',
  openingHours: [{ days: ['Monday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], opens: '09:00', closes: '17:00' }],
  hoursSummary: ['Monday and Wednesday to Saturday, 9 AM to 5 PM', 'Closed Tuesday and Sunday'],
}

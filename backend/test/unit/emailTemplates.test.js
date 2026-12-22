import { describe, it, expect } from 'vitest';
import { formatSalonTime, renderEmail } from '../../src/domain/emailTemplates.js';

const ZONE = 'America/Port_of_Spain';
const START = new Date('2026-11-04T14:00:00Z');
const TIME = 'Wednesday 4 November 2026, 10:00 AM (Trinidad time)';
const PHONE = '868-555-0100';

const client = (over = {}) => ({
  firstName: 'Ana',
  lastName: 'Lee',
  phone: '868-555-0199',
  email: 'ana@example.com',
  anonymizedAt: null,
  decision: null,
  ...over,
});
const appt = (over = {}) => ({
  startAt: START,
  timezone: ZONE,
  status: 'confirmed',
  service: { name: 'Silk press', durationMinutes: 90 },
  cancellation: null,
  ...over,
});
const render = (eventType, recipientKind, over = {}) =>
  renderEmail({
    eventType,
    recipientKind,
    appointment: eventType.startsWith('client.') ? null : appt(),
    client: client(),
    salonPhone: PHONE,
    zone: ZONE,
    assetBaseUrl: 'https://assets.test',
    eligibility: { canBook: true, reason: null, nextWindowOpensAt: null },
    ...over,
  });

describe('formatSalonTime (NTF-07)', () => {
  it('formats in Trinidad time', () => {
    expect(formatSalonTime(START, ZONE)).toBe(TIME);
  });
  it('uses the IANA name for other zones', () => {
    expect(formatSalonTime(START, 'America/New_York')).toBe(
      'Wednesday 4 November 2026, 9:00 AM (America/New_York)',
    );
  });
});

describe('renderEmail subjects and facts', () => {
  const rows = [
    ['appointment.created', 'client', 'Your appointment is booked', ['Silk press', TIME, PHONE]],
    ['appointment.created', 'owner', 'New booking: Ana Lee', ['Ana Lee', 'Silk press', TIME]],
    ['appointment.cancelled', 'client', 'Your appointment was cancelled', ['Silk press', TIME, PHONE]],
    ['appointment.cancelled', 'owner', 'Cancelled: Ana Lee', ['Ana Lee', 'Silk press', TIME, 'too busy']],
    ['appointment.rescheduled', 'client', 'Your appointment has moved', ['Silk press', TIME, PHONE]],
    ['appointment.rescheduled', 'owner', 'Moved: Ana Lee', ['Ana Lee', 'Silk press', TIME]],
    ['client.application_received', 'owner', 'New client application: Ana Lee', ['Ana Lee', '868-555-0199']],
    ['client.approved', 'client', 'You can now book online', ['Ana']],
    ['client.rejected', 'client', 'About your application', ['Ana', PHONE]],
  ];
  it('the application email omits the phone line when there is no phone', () => {
    for (const phone of [null, '']) {
      const out = render('client.application_received', 'owner', { client: { ...client(), phone } });
      expect(out.text).not.toContain('Phone');
      expect(out.text).not.toContain('null');
    }
  });
  it.each(rows)('%s to %s', (ev, kind, subject, facts) => {
    const over = ev === 'appointment.cancelled' ? { appointment: appt({ cancellation: { reason: 'too busy' } }) } : {};
    const out = render(ev, kind, over);
    expect(out.subject).toBe(subject);
    for (const f of facts) {
      expect(out.text).toContain(f);
      expect(out.html).toContain(f);
    }
  });

  it('omits the phone line when salonPhone is empty', () => {
    const out = render('appointment.created', 'client', { salonPhone: null });
    expect(out.text).not.toMatch(/null|undefined/);
    expect(out.html).not.toMatch(/null|undefined/);
  });
});

describe('the approval email says what the client can do now', () => {
  const approved = (eligibility) => render('client.approved', 'client', { eligibility });
  const closed = (nextWindowOpensAt) => approved({ canBook: false, reason: 'NEW_CLIENT_WINDOW_CLOSED', nextWindowOpensAt });
  const line = (out) => out.text.split('\n')[3];

  it('EML-07: they can book', () => {
    const out = approved({ canBook: true, reason: null, nextWindowOpensAt: null });
    expect(out.subject).toBe('You can now book online');
    expect(line(out)).toBe('Your application was approved. You can now book online.');
  });

  it('EML-07: new-client bookings open later', () => {
    const out = closed(START);
    expect(out.subject).toBe('Your application was approved');
    expect(line(out)).toBe(`Your application was approved. New-client bookings open on ${TIME}. You can join the standby list in the meantime.`);
  });

  it('EML-07: no new-client period is set', () => {
    const out = closed(null);
    expect(out.subject).toBe('Your application was approved');
    expect(line(out)).toBe("Your application was approved. The next new-client booking period hasn't been set yet. Please check back soon. You can join the standby list in the meantime.");
  });

  it('EML-07: every place in this period is taken', () => {
    const out = approved({ canBook: false, reason: 'LIMIT_REACHED', nextWindowOpensAt: null });
    expect(out.subject).toBe('Your application was approved');
    expect(line(out)).toBe('Your application was approved. All new-client places in this period are taken.');
  });

  it('EML-07: any other answer, or none, promises nothing', () => {
    for (const eligibility of [undefined, { canBook: false, reason: 'SUSPENDED', nextWindowOpensAt: null }]) {
      const out = approved(eligibility);
      expect(out.subject).toBe('Your application was approved');
      expect(line(out)).toBe('Your application was approved.');
      expect(out.html).not.toContain('book online');
    }
  });
});

describe('escaping (NTF-06)', () => {
  it('escapes client and service names', () => {
    const xss = '<img src=x onerror=alert(1)>';
    const out = render('appointment.created', 'owner', {
      client: client({ firstName: xss }),
      appointment: appt({ service: { name: xss, durationMinutes: 30 } }),
    });
    expect(out.html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(out.html).not.toContain('<img src=x');
  });
  it('escapes quotes and ampersands', () => {
    const out = render('appointment.created', 'owner', {
      client: client({ firstName: `A&"'B` }),
    });
    expect(out.html).toContain('A&amp;&quot;&#39;B');
  });
});

describe("the client's note", () => {
  const note = '<b>hi</b> & "x"';

  it("CNS-09: the owner's new-booking email shows the note, escaped in HTML and plain in text", () => {
    const out = render('appointment.created', 'owner', { appointment: appt({ clientNotes: note }) });
    expect(out.html).toContain('&lt;b&gt;hi&lt;/b&gt; &amp; &quot;x&quot;');
    expect(out.html).not.toContain('<b>hi');
    expect(out.text).toContain(`Client's note: ${note}`);
  });

  it("CNS-09: the client's email never shows the note", () => {
    const out = render('appointment.created', 'client', { appointment: appt({ clientNotes: note }) });
    expect(out.text).not.toContain('hi');
    expect(out.html).not.toContain('&lt;b&gt;hi');
  });

  it('CNS-09: no note, no line', () => {
    const out = render('appointment.created', 'owner', { appointment: appt({ clientNotes: '' }) });
    expect(out.text).not.toContain("Client's note");
  });
});

describe('privacy', () => {
  it('never includes the rejection reason', () => {
    const out = render('client.rejected', 'client', {
      client: client({ decision: { reason: 'secret reason' } }),
    });
    expect(out.text).not.toContain('secret reason');
    expect(out.html).not.toContain('secret reason');
  });
  it('shows an anonymized client as Deleted client', () => {
    const out = render('appointment.created', 'owner', {
      client: client({ firstName: 'Deleted', lastName: 'client', anonymizedAt: new Date() }),
    });
    expect(out.subject).toBe('New booking: Deleted client');
    expect(out.text).toContain('Deleted client');
    expect(out.text).not.toContain('Deleted client client');
  });
});

describe('fix round 1', () => {
  it('strips control characters from subjects', () => {
    const out = render('appointment.created', 'owner', {
      client: client({ lastName: 'Lee\r\nBcc: x@y.z' }),
    });
    expect(out.subject).not.toMatch(/[\r\n]/);
  });
  it('keeps user values as plain text in text output', () => {
    const xss = '<img src=x onerror=alert(1)>';
    const out = render('appointment.created', 'owner', { client: client({ firstName: xss }) });
    expect(out.text).toContain(xss);
    expect(out.text).not.toContain('&lt;');
  });
  it('says Not given when the owner cancellation has no reason', () => {
    const out = render('appointment.cancelled', 'owner', { appointment: appt({ cancellation: null }) });
    expect(out.text).toContain('Not given');
  });
});

describe('pricing part 1 lines', () => {
  const sewIn = { name: 'Sew-in with leave-out', priceCents: 70000, priceType: 'from', currency: 'TTD' };
  const colour = { name: 'Short hair colour', priceCents: 42000, priceType: 'from', currency: 'TTD' };
  const balayage = { name: 'Balayage', priceCents: null, priceType: 'consultation', currency: 'TTD' };
  const consultation = { name: 'Consultation', priceCents: 15000, priceType: 'fixed', currency: 'TTD', kind: 'consultation' };

  it("★NTF-18: the client's booked email lists the services joined by ' + ' and says the price in each form", () => {
    const two = render('appointment.created', 'client', { appointment: appt({ service: sewIn, extraServices: [colour] }) });
    expect(two.text).toContain('Service: Sew-in with leave-out + Short hair colour');
    expect(two.text).toContain('Price: From TTD 1,120, paid at the salon');
    const mixed = render('appointment.created', 'client', { appointment: appt({ service: sewIn, extraServices: [balayage] }) });
    expect(mixed.text).toContain('Price: From TTD 700 + price at consultation, paid at the salon');
    expect(render('appointment.created', 'client', { appointment: appt({ service: balayage }) }).text).toContain('Price: Price at consultation');
    expect(render('appointment.created', 'client', { appointment: appt({ service: consultation }) }).text).toContain('Price: TTD 150, paid at the salon');
    // An old snapshot: no priceType, so a fixed price
    const old = render('appointment.created', 'client', { appointment: appt({ service: { name: 'Hair Styling', priceCents: 25000, currency: 'TTD' } }) });
    expect(old.text).toContain('Service: Hair Styling');
    expect(old.text).toContain('Price: TTD 250, paid at the salon');
    // No price at all: no line
    expect(render('appointment.created', 'client').text).not.toContain('Price:');
  });

  it('NTF-18: every appointment email names all the services', () => {
    for (const [type, who] of [['appointment.cancelled', 'client'], ['appointment.rescheduled', 'owner'], ['appointment.created', 'owner']]) {
      expect(render(type, who, { appointment: appt({ service: sewIn, extraServices: [colour] }) }).text).toContain('Sew-in with leave-out + Short hair colour');
    }
  });

  it("★NTF-19: the owner's new-booking email has the For and Hair lines when present; the client's never", () => {
    const appointment = appt({ service: consultation, consultFor: { groups: ['extensions', 'colour'], oneVisit: 'yes' }, hair: { length: 'long', thickness: 'thick', bundles: 4 } });
    const owner = render('appointment.created', 'owner', { appointment });
    expect(owner.text).toContain('For: Hair extensions + Colour, in one visit');
    expect(owner.text).toContain('Hair: Long length, thick, 4 bundles');
    const client = render('appointment.created', 'client', { appointment });
    expect(client.text).not.toContain('For:');
    expect(client.text).not.toContain('Hair:');
    const none = render('appointment.created', 'owner');
    expect(none.text).not.toContain('For:');
    expect(none.text).not.toContain('Hair:');
  });

  it('NTF-19: the other forms of the lines', () => {
    const line = (over) => render('appointment.created', 'owner', { appointment: appt(over) }).text;
    expect(line({ consultFor: { groups: [], oneVisit: null } })).toContain('For: Not sure yet');
    expect(line({ consultFor: { groups: ['weddings'] } })).toContain('For: Weddings\n');
    expect(line({ consultFor: { groups: ['colour', 'keratin'], oneVisit: 'separate' } })).toContain('For: Colour + Keratin, in separate visits');
    expect(line({ consultFor: { groups: ['colour', 'keratin'], oneVisit: 'not_sure' } })).toContain('For: Colour + Keratin, not sure about one visit');
    expect(line({ hair: { bundles: 6 } })).toContain('Hair: 6 or more bundles');
    expect(line({ hair: { thickness: 'not_sure' } })).toContain('Hair: Thickness not sure');
    expect(line({ hair: { length: 'short', thickness: 'fine' } })).toContain('Hair: Short length, fine');
  });

  it('NTF-19: the values are escaped in HTML', () => {
    const out = render('appointment.created', 'owner', { appointment: appt({ service: { name: '<i>X</i>', priceCents: 100, currency: 'TTD' }, extraServices: [{ name: 'A & B', priceCents: 100, currency: 'TTD' }] }) });
    expect(out.html).toContain('&lt;i&gt;X&lt;/i&gt; + A &amp; B');
  });
});

describe('the reminder email (REM-05)', () => {
  // 18:00Z is 2:00 PM in Trinidad
  const visit = appt({ startAt: new Date('2026-12-02T18:00:00Z'), service: { name: 'Silk press' }, extraServices: [{ name: 'Trim' }] });

  it('says when, what and where, with the map and the call line', () => {
    const out = render('appointment.reminder', 'client', { appointment: visit });
    expect(out.subject).toBe('Reminder: your appointment tomorrow at 2:00 PM');
    expect(out.text.split('\n')).toEqual([
      'See you tomorrow',
      '',
      'Hi Ana,',
      'This is a reminder of your appointment tomorrow.',
      'Service: Silk press + Trim',
      'When: Wednesday 2 December 2026, 2:00 PM (Trinidad time)',
      "Where: Teion's Salon, Goodwill Road, Enterprise",
      `Can't make it? Call ${PHONE} so someone else can have the time.`,
      'Open the map: https://maps.app.goo.gl/PpqTd7K4U2S6NG2x9',
      '',
      "Teion's Salon · Goodwill Road, Enterprise",
    ]);
  });

  it('without a phone, asks the client to let us know', () => {
    const out = render('appointment.reminder', 'client', { appointment: visit, salonPhone: undefined });
    expect(out.text).toContain("\nCan't make it? Please let us know so someone else can have the time.\n");
  });

  it('has no owner copy', () => {
    expect(() => render('appointment.reminder', 'owner', { appointment: visit })).toThrow(/No email template/);
  });
});

// Nicer emails (plan 2026-11-27-email-look)
const MAP = 'https://maps.app.goo.gl/PpqTd7K4U2S6NG2x9';
const ALL = [
  ['appointment.created', 'client', "You're booked"],
  ['appointment.cancelled', 'client', 'Appointment cancelled'],
  ['appointment.rescheduled', 'client', 'Your new time'],
  ['appointment.reminder', 'client', 'See you tomorrow'],
  ['client.approved', 'client', "You're approved"],
  ['client.rejected', 'client', 'About your application'],
  ['appointment.created', 'owner', 'New booking'],
  ['appointment.cancelled', 'owner', 'Cancelled'],
  ['appointment.rescheduled', 'owner', 'Moved'],
  ['client.application_received', 'owner', 'New application'],
];
const WITH_MAP = new Set(['appointment.created:client', 'appointment.rescheduled:client', 'appointment.reminder:client']);
const escaped = (v) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const unescaped = (v) => v.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

describe('EML-01: the salon frame on all ten emails', () => {
  it.each(ALL)('%s to %s', (ev, kind, heading) => {
    const out = render(ev, kind);
    expect(out.html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(out.html).toContain('lang="en"');
    expect(out.html).toContain('color-scheme');
    for (const colour of ['#0D0B0E', '#E9EAE8', '#FFFFFF']) expect(out.html).toContain(colour);
    expect(out.html).toContain(escaped(heading));
    expect(out.html).not.toMatch(/<style|class=|<script/i);
    expect(out.text.split('\n')[0]).toBe(heading);
  });

  it('every detail row in the HTML is a Label: value line in the text', () => {
    for (const [ev, kind] of ALL) {
      const out = render(ev, kind);
      const rows = [...out.html.matchAll(/data-row="([^"]*)"[^>]*>[\s\S]*?data-value[^>]*>([^<]*)</g)];
      for (const [, label, value] of rows) expect(out.text).toContain(`${unescaped(label)}: ${unescaped(value)}`);
      if (ev.startsWith('appointment.')) expect(rows.length).toBeGreaterThan(1);
    }
  });
});

describe('EML-02: the map button', () => {
  it.each(ALL)('%s to %s', (ev, kind) => {
    const out = render(ev, kind);
    if (WITH_MAP.has(`${ev}:${kind}`)) {
      expect(out.html.match(new RegExp(`<a href="${MAP}"`, 'g'))).toHaveLength(1);
      expect(out.html).toContain('Open the map');
      expect(out.text).toContain(`Open the map: ${MAP}`);
    } else {
      expect(out.html).not.toContain('Open the map');
      expect(out.text).not.toContain('Open the map');
    }
  });
});

describe('EML-03: the logo', () => {
  it('points at the hosted logo with its alt text', () => {
    const out = render('appointment.created', 'client');
    expect(out.html).toMatch(/<img src="https:\/\/assets\.test\/email\/logo\.png"[^>]*alt="Teion&#39;s Salon"/);
    expect(out.html).toMatch(/<img[^>]*width="120"/);
  });
  it('shows the name in gold text without a base URL', () => {
    const out = render('appointment.created', 'client', { assetBaseUrl: null });
    expect(out.html).not.toContain('<img');
    expect(out.html).toContain('Teion&#39;s Salon');
    expect(out.html).toContain('#F0BB0D');
  });
  it('escapes the base URL in the attribute', () => {
    const out = render('appointment.created', 'client', { assetBaseUrl: 'https://a.test/x"y' });
    expect(out.html).not.toContain('x"y');
    expect(out.html).toContain('x&quot;y/email/logo.png');
  });
});

describe('EML-04: escaping in the new places', () => {
  const name = `<b>"A'&`;
  const svc = '<i>x</i>';
  it('escapes the greeting and row values, keeps the text raw', () => {
    const c = render('appointment.created', 'client', { client: client({ firstName: name }), appointment: appt({ service: { name: svc } }) });
    expect(c.html).toContain(`Hi ${escaped(name)},`);
    expect(c.html).toContain(escaped(svc));
    expect(c.html).not.toContain(name);
    expect(c.html).not.toContain(svc);
    expect(c.text).toContain(`Hi ${name},`);
    expect(c.text).toContain(`Service: ${svc}`);
    const o = render('appointment.created', 'owner', { client: client({ firstName: name }), appointment: appt({ service: { name: svc } }) });
    expect(o.html).toContain(escaped(svc));
    expect(o.html).not.toContain(svc);
  });
});

describe('EML-05: the footer and missing data', () => {
  const lastLines = (out, n) => out.text.split('\n').slice(-n);
  it('client footers', () => {
    for (const ev of ['appointment.created', 'appointment.rescheduled']) {
      expect(lastLines(render(ev, 'client'), 2)).toEqual([`Need to change it? Call ${PHONE}.`, "Teion's Salon · Goodwill Road, Enterprise"]);
    }
    for (const ev of ['appointment.cancelled', 'client.approved', 'client.rejected']) {
      expect(lastLines(render(ev, 'client'), 2)).toEqual([`Questions? Call ${PHONE}.`, "Teion's Salon · Goodwill Road, Enterprise"]);
    }
    const r = render('appointment.reminder', 'client');
    expect(r.text).not.toContain('Need to change it');
    expect(r.text).not.toContain('Questions?');
    expect(lastLines(r, 1)).toEqual(["Teion's Salon · Goodwill Road, Enterprise"]);
    expect(render('appointment.created', 'client').html).toContain('Teion&#39;s Salon · Goodwill Road, Enterprise');
  });
  it("Teion's footer", () => {
    for (const [ev, kind] of ALL.filter(([, k]) => k === 'owner')) {
      const out = render(ev, kind);
      expect(lastLines(out, 1)).toEqual(['Sent by your booking site.']);
      expect(out.text).not.toContain('Goodwill Road');
      expect(out.html).toContain('Sent by your booking site.');
    }
  });
  it('never prints null, undefined, an empty call or an empty label', () => {
    const bare = { salonPhone: null, assetBaseUrl: null, client: client({ firstName: 'Deleted', lastName: 'client', anonymizedAt: new Date(), phone: null }) };
    for (const [ev, kind] of ALL) {
      const out = render(ev, kind, bare);
      for (const s of [out.html, out.text]) expect(s).not.toMatch(/null|undefined|Call \.|Call {2}/);
      expect(out.text).not.toMatch(/^[A-Za-z' ]+: *$/m);
      expect(out.html).not.toMatch(/data-value[^>]*>\s*</);
    }
  });
});

describe('final review fixes', () => {
  it('EML-01b: Outlook for Windows keeps the button padded and the frame 600 px wide', () => {
    const out = render('appointment.created', 'client');
    // Word ignores padding on <a>, so the gold cell carries it too
    expect(out.html).toMatch(/<td bgcolor="#F0BB0D"[^>]*style="[^"]*mso-padding-alt:12px 20px/);
    // Word ignores max-width, so the frame table also has a width attribute
    expect(out.html).toMatch(/<table[^>]*width="600"[^>]*style="[^"]*max-width:600px/);
  });

  it('EML-01c: the inbox preview is the intro alone, hidden in Outlook too', () => {
    const out = render('appointment.created', 'client');
    expect(out.html).toMatch(/<div style="[^"]*mso-hide:all[^"]*">Your appointment is booked\.(?:&#8199;&#65279;&#847; ){20,}<\/div>/);
  });
});


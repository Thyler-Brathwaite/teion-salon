import { SALON_PROFILE } from './settings.js';

// The salon's email look (plan 2026-11-27-email-look, R-C/R-D/R-E): email-safe HTML
// (layout tables, inline styles only) and the matching plain text, from a builder's parts.
// Pure. Every value in HTML goes through escapeHtml, attributes included.

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const BLACK = '#0D0B0E';
const PAGE = '#E9EAE8';
const CARD = '#FFFFFF';
const GOLD = '#F0BB0D';
const MUTED = '#555555';
const FONT = 'Arial,Helvetica,sans-serif';
const ADDRESS = `${SALON_PROFILE.name} · ${SALON_PROFILE.address.line}, ${SALON_PROFILE.address.locality}`;
const OWNER_FOOTER = 'Sent by your booking site.';
// Invisible filler after the preheader, so inbox previews stop at the intro instead of running on into the email
const PREVIEW_STOP = '&#8199;&#65279;&#847; '.repeat(40);

function footerLines({ footer, callLine }, salonPhone) {
  if (footer === 'owner') return [OWNER_FOOTER];
  const call = callLine && salonPhone ? `${callLine} Call ${salonPhone}.` : null;
  return [call, ADDRESS].filter(Boolean);
}

function textOf(parts, footer) {
  const lines = [
    parts.heading,
    '',
    parts.greeting,
    parts.intro,
    ...parts.rows.map(({ label, value }) => `${label}: ${value}`),
    ...parts.after,
    parts.button ? `${parts.button.label}: ${parts.button.href}` : null,
    '',
    ...footer,
  ];
  return lines.filter((line) => line !== null && line !== undefined).join('\n');
}

function logoCell(assetBaseUrl) {
  const name = escapeHtml(SALON_PROFILE.name);
  if (!assetBaseUrl) {
    return `<span style="font-family:${FONT};font-size:20px;font-weight:bold;color:${GOLD};">${name}</span>`;
  }
  const src = escapeHtml(`${assetBaseUrl}/email/logo.png`);
  return `<img src="${src}" width="120" height="53" alt="${name}" style="display:block;margin:0 auto;border:0;width:120px;height:53px;font-family:${FONT};font-size:20px;font-weight:bold;color:${GOLD};">`;
}

const para = (text, extra = '') =>
  `<p style="margin:0 0 12px;font-family:${FONT};font-size:16px;line-height:24px;color:${BLACK};${extra}">${escapeHtml(text)}</p>`;

function rowHtml({ label, value }) {
  return `<tr><td data-row="${escapeHtml(label)}" style="padding:0 0 12px;font-family:${FONT};">`
    + `<span style="display:block;font-size:13px;line-height:18px;color:${MUTED};">${escapeHtml(label)}</span>`
    + `<span data-value style="display:block;font-size:16px;line-height:22px;font-weight:bold;color:${BLACK};">${escapeHtml(value)}</span>`
    + '</td></tr>';
}

function buttonHtml(button) {
  return '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 0;"><tr>'
    + `<td bgcolor="${GOLD}" style="background:${GOLD};border-radius:4px;mso-padding-alt:12px 20px;">`
    + `<a href="${escapeHtml(button.href)}" style="display:inline-block;padding:12px 20px;min-height:20px;font-family:${FONT};font-size:16px;line-height:20px;font-weight:bold;color:${BLACK};text-decoration:none;border-radius:4px;">${escapeHtml(button.label)}</a>`
    + '</td></tr></table>';
}

function htmlOf(parts, footer, { subject, assetBaseUrl }) {
  const card = [
    parts.greeting ? para(parts.greeting) : '',
    parts.intro ? para(parts.intro) : '',
    parts.rows.length
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${parts.rows.map(rowHtml).join('')}</table>`
      : '',
    ...parts.after.map((line) => para(line)),
    parts.button ? buttonHtml(parts.button) : '',
  ].join('');
  const foot = footer
    .map((line) => `<p style="margin:0 0 4px;font-family:${FONT};font-size:13px;line-height:18px;color:${MUTED};">${escapeHtml(line)}</p>`)
    .join('');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(subject)}</title>
</head>
<body bgcolor="${PAGE}" style="margin:0;padding:0;background:${PAGE};">
<div style="display:none;max-height:0;opacity:0;font-size:1px;line-height:1px;color:${PAGE};mso-hide:all;">${escapeHtml(parts.intro ?? '')}${PREVIEW_STOP}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${PAGE}" style="background:${PAGE};">
<tr><td align="center" style="padding:0;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">
<tr><td align="center" bgcolor="${BLACK}" style="background:${BLACK};padding:20px;">${logoCell(assetBaseUrl)}</td></tr>
<tr><td style="padding:24px 20px 0;">
<h1 style="margin:0 0 16px;font-family:${FONT};font-size:22px;line-height:28px;font-weight:bold;text-transform:uppercase;color:${BLACK};">${escapeHtml(parts.heading)}</h1>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${CARD}" style="background:${CARD};">
<tr><td style="padding:18px;">${card}</td></tr>
</table>
</td></tr>
<tr><td style="padding:16px 20px 28px;">${foot}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;
}

// parts: { heading, greeting?, intro?, rows: [{ label, value }], button?: { label, href },
//          after: string[], footer: 'client' | 'owner', callLine? }
export function frameEmail(parts, { subject, salonPhone, assetBaseUrl }) {
  const clean = {
    ...parts,
    greeting: parts.greeting || null,
    intro: parts.intro || null,
    rows: (parts.rows ?? []).filter((row) => row && row.value),
    after: (parts.after ?? []).filter(Boolean),
    button: parts.button ?? null,
  };
  const footer = footerLines(clean, salonPhone);
  return { text: textOf(clean, footer), html: htmlOf(clean, footer, { subject, assetBaseUrl }) };
}

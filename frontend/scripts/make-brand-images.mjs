// One-off generator for the brand icons and the social image (F2 R3).
// Run once with sharp installed temporarily: npm i --no-save sharp && node scripts/make-brand-images.mjs
// Commit the outputs in public/, not sharp.
import { writeFileSync } from 'node:fs'
import sharp from 'sharp'

const LOGO = 'src/assets/logo.webp'
const HERO = 'src/assets/hero-1.webp'
const black = { r: 0, g: 0, b: 0, alpha: 1 }

// The logo, fitted inside a black square of the given size with a margin.
async function onBlack(size, margin = 0.14) {
  const inner = Math.round(size * (1 - margin * 2))
  const logo = await sharp(LOGO).resize(inner, inner, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer()
  return sharp({ create: { width: size, height: size, channels: 4, background: black } })
    .composite([{ input: logo, gravity: 'center' }])
    .png()
    .toBuffer()
}

// favicon.svg: a 64 px PNG of the logo, embedded as a data URI on a black square.
const png64 = await onBlack(64, 0.08)
writeFileSync(
  'public/favicon.svg',
  `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" fill="#000"/><image href="data:image/png;base64,${png64.toString('base64')}" width="64" height="64"/></svg>\n`,
)

// favicon.ico: one 32 px PNG entry in an ICO container.
const png32 = await onBlack(32, 0.08)
const head = Buffer.alloc(22)
head.writeUInt16LE(0, 0)
head.writeUInt16LE(1, 2)
head.writeUInt16LE(1, 4)
head.writeUInt8(32, 6)
head.writeUInt8(32, 7)
head.writeUInt16LE(1, 10) // planes
head.writeUInt16LE(32, 12) // bits per pixel
head.writeUInt32LE(png32.length, 14)
head.writeUInt32LE(22, 18) // image offset
writeFileSync('public/favicon.ico', Buffer.concat([head, png32]))

writeFileSync('public/apple-touch-icon.png', await onBlack(180))

// og-image.jpg: hero cover-cropped to 1200x630, 55% black overlay, logo centred.
const W = 1200
const H = 630
const hero = await sharp(HERO).resize(W, H, { fit: 'cover', position: 'centre' }).toBuffer()
const overlay = await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0.55 } } }).png().toBuffer()
const logo = await sharp(LOGO).resize(360, 360, { fit: 'inside' }).png().toBuffer()
await sharp(hero)
  .composite([
    { input: overlay, left: 0, top: 0 },
    { input: logo, gravity: 'center' },
  ])
  .jpeg({ quality: 82, mozjpeg: true })
  .toFile('public/og-image.jpg')

// The hero's logo (01 §3.57): two renditions cut from the full-size PNG, transparency kept.
async function logoRendition(width, file) {
  const info = await sharp('src/assets/logo.png')
    .resize({ width, fit: 'inside' })
    .webp({ quality: 80, alphaQuality: 90, effort: 6 })
    .toFile(file)
  console.log(file, `${info.width}x${info.height}`, `${(info.size / 1024).toFixed(1)} kB`)
}
await logoRendition(720, 'src/assets/logo-hero-720.webp')
await logoRendition(1280, 'src/assets/logo-hero-1280.webp')

console.log('Brand images written to public/ and src/assets/')

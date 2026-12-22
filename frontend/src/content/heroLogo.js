// The hero's logo (01 §3.57): how wide it shows (Hero.css). The <img> and the build's preload both name these
// sizes, so the browser picks the same rendition for both. No imports: vite.config.js reads it via the plugin.
// Below 600 px the slot is 240px on purpose, not the logo's real width (up to about 370 px): even a 3x phone then
// picks the 720 file (about 2x), and the 1280 one never competes with the hero photo, the page's largest paint
// (Lighthouse, 2026-12-11). Tablets and laptops get their real widths. The CSS sets the shown width either way.
export const HERO_LOGO_SIZES = '(min-width: 1024px) min(44vw, 640px), (min-width: 600px) min(86vw, 560px), 240px'

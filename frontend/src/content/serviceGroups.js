// Teion's seven service groups (pricing part 1, 01 §3.41), in the order they show everywhere.
// The lines are the front-page cards' copy (12-website-copy); photos are placeholders (P1-M).
import { IMAGES } from './images.js'

const group = (key, name, line) => ({ key, name, line, photo: IMAGES.serviceGroups[key] })

export const GROUPS = [
  group('extensions', 'Hair extensions', 'Sew-ins, closures, frontals and wigs, installed and styled.'),
  group('colour', 'Colour', 'Root touch-ups, all-over colour, highlights, balayage and grey blending.'),
  group('relaxer', 'Relaxer', 'Root touch-ups and first relaxers.'),
  group('keratin', 'Keratin', 'Smooth, frizz-free hair that lasts.'),
  group('cutting', 'Cutting', 'Cuts and styles for short, medium and long hair.'),
  group('pixie', 'Pixie cut and relaxer', 'A pixie cut with a relaxer, and colour if you like.'),
  group('weddings', 'Weddings', 'Bridal styling at the salon or at your home.'),
]

export const GROUP_KEYS = GROUPS.map((g) => g.key)
export const groupByKey = (key) => GROUPS.find((g) => g.key === key) ?? null

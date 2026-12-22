import { weeklyHoursOn } from './openingHours.js';
import { horizonEnd, salonDateOf } from './time.js';

// Public reads for the website (04 §9): the service list and the salon's
// details, hours and closures. Closures run from now to the booking horizon,
// so one already in progress is included.
export function createCatalogQueries({ repos, clock }) {
  const db = repos.booking;

  const services = ({ kind = null } = {}) => db.listActiveServices({ kind });

  async function salon() {
    const now = clock.now();
    const { settings, weeklyHours } = await db.loadContext();
    const zone = settings.timezone;
    const closures = await db.closuresOverlapping(now, horizonEnd(now, zone, settings.horizonMonths));
    return { timezone: zone, phone: settings.salonPhone, hours: weeklyHoursOn(salonDateOf(now, zone), weeklyHours), closures };
  }

  return { services, salon };
}

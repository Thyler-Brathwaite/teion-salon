import { Router } from 'express';
import { byUser, rateLimit } from '../middleware/rateLimit.js';
import { adminAvailabilityRouter, availabilityRouter } from './availability.js';
import { adminAppointmentsRouter, meAppointmentsRouter } from './appointments.js';
import { adminClosuresRouter } from './closures.js';
import { adminHoldsRouter } from './holds.js';
import { adminClientsRouter } from './clients.js';
import { meRouter } from './me.js';
import { adminStandbyRouter, meStandbyRouter } from './standby.js';
import { adminWindowsRouter } from './windows.js';
import { adminConfigRouter } from './config.js';
import { adminReadsRouter } from './adminReads.js';
import { adminNotificationsRouter } from './notifications.js';
import { adminProblemsRouter } from './problems.js';
import { adminHolidaysRouter } from './holidays.js';
import { publicRouter } from './public.js';
import { adminRegularsLinkRouter, publicRegularsLinkRouter } from './regularsLink.js';

// Feature routers, added as each step lands. Booking routes need the booking
// service (deps.services), so apps built without a database get empty routers.
export function defaultRouters({ services, clock, limiters } = {}) {
  const routers = { public: Router(), me: Router(), admin: Router(), availability: Router() };
  // Every route that takes an Idempotency-Key also counts against the write limit
  const writeLimit = limiters ? rateLimit({ limiter: limiters.write, key: byUser, clock }) : (req, res, next) => next();
  if (services?.booking) {
    const deps = { booking: services.booking, idempotencyRepo: services.idempotencyRepo, clock, writeLimit };
    routers.me.use(meAppointmentsRouter(deps));
    routers.admin.use(adminAppointmentsRouter(deps));
    routers.admin.use(adminClosuresRouter(deps));
    routers.admin.use(adminHoldsRouter(deps));
    if (services.standby) {
      const standbyDeps = { standby: services.standby, idempotencyRepo: services.idempotencyRepo, clock, writeLimit };
      routers.me.use(meStandbyRouter(standbyDeps));
      routers.admin.use(adminStandbyRouter(standbyDeps));
    }
  }
  if (services?.clients) {
    routers.admin.use(adminClientsRouter({ clients: services.clients, booking: services.booking, idempotencyRepo: services.idempotencyRepo, clock, writeLimit }));
    routers.me.use(meRouter({ clients: services.clients, idempotencyRepo: services.idempotencyRepo, clock, limiters, writeLimit }));
  }
  if (services?.windows) {
    routers.admin.use(adminWindowsRouter({ windows: services.windows }));
  }
  if (services?.config) {
    routers.admin.use(adminConfigRouter({ config: services.config }));
  }
  if (services?.adminQueries) {
    routers.admin.use(adminReadsRouter({ adminQueries: services.adminQueries, freed: services.freed }));
  }
  if (services?.notifications) {
    routers.admin.use(adminNotificationsRouter({ notifications: services.notifications, problems: services.problems }));
  }
  if (services?.problems) {
    routers.admin.use(adminProblemsRouter({ problems: services.problems }));
  }
  if (services?.holidays) {
    routers.admin.use(adminHolidaysRouter({ holidays: services.holidays, writeLimit }));
  }
  if (services?.regularsLink) {
    routers.admin.use(adminRegularsLinkRouter({ regularsLink: services.regularsLink, writeLimit }));
    routers.public.use(publicRegularsLinkRouter({ regularsLink: services.regularsLink }));
  }
  if (services?.catalog) {
    routers.public.use(publicRouter({ catalog: services.catalog }));
  }
  if (services?.availability) {
    routers.availability.use(availabilityRouter({ availability: services.availability }));
    routers.admin.use(adminAvailabilityRouter({ availability: services.availability }));
  }
  return routers;
}

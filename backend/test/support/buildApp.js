import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { createLogger } from '../../src/lib/logger.js';
import { createFixedClock } from '../../src/lib/clock.js';
import { createMemoryLimiter } from '../../src/lib/rateLimiters.js';
import { createFakeAuth } from './fakeAuth.js';
import { createLogCapture } from './logCapture.js';
import { validEnv } from './env.js';
import { createBookingRepo } from '../../src/repositories/bookingRepo.js';
import { createIdempotencyRepo } from '../../src/repositories/idempotencyRepo.js';
import { createBookingService } from '../../src/domain/bookingService.js';
import { createClientRepo } from '../../src/repositories/clientRepo.js';
import { createClientService } from '../../src/domain/clientService.js';
import { createFakeDirectory } from './fakeDirectory.js';
import { createAvailabilityQueries } from '../../src/domain/availabilityQueries.js';
import { createCatalogQueries } from '../../src/domain/catalogQueries.js';
import { createWindowRepo } from '../../src/repositories/windowRepo.js';
import { createNotificationService } from '../../src/domain/notificationService.js';
import { createWindowService } from '../../src/domain/windowService.js';
import { createStandbyRepo } from '../../src/repositories/standbyRepo.js';
import { createStandbyService } from '../../src/domain/standbyService.js';
import { createHolidayService } from '../../src/domain/holidayService.js';
import { createOutboxRepo } from '../../src/repositories/outboxRepo.js';
import { createConfigRepo } from '../../src/repositories/configRepo.js';
import { createConfigService } from '../../src/domain/configService.js';
import { createAdminReadRepo } from '../../src/repositories/adminReadRepo.js';
import { createAdminQueries } from '../../src/domain/adminQueries.js';
import { createOutboxSender } from '../../src/domain/outboxSender.js';
import { createProblemRepo } from '../../src/repositories/problemRepo.js';
import { createProblemService } from '../../src/domain/problemService.js';
import { createRegularsLinkRepo } from '../../src/repositories/regularsLinkRepo.js';
import { createRegularsLinkService } from '../../src/domain/regularsLinkService.js';
import { createFreedQueries } from '../../src/domain/freedQueries.js';

export const OWNER = 'user_owner1';
export const CUSTOMER = 'user_customer1';

// Builds an app with test defaults; any dependency can be overridden.
export function buildApp(overrides = {}) {
  const logs = createLogCapture();
  const clock = overrides.clock ?? createFixedClock('2026-11-02T12:00:00Z');
  const generous = () => createMemoryLimiter({ limit: 10_000, windowMs: 60_000, clock });
  const deps = {
    config: loadConfig({ ...validEnv, ...overrides.env }),
    logger: createLogger({ level: 'info', destination: logs.stream }),
    auth: createFakeAuth(),
    db: { ping: async () => {} },
    clock,
    limiters: { health: generous(), public: generous(), me: generous(), admin: generous(), write: generous(), application: generous(), ...overrides.limiters },
    ...overrides.deps,
  };
  return { app: createApp(deps), logs, deps };
}

// An app wired to a real test database with the booking service, the way
// server.js wires production. hooks are the test-only barriers/fault points.
export async function buildBookingApp(ctx, { clock = createFixedClock('2026-11-02T12:00:00Z'), hooks = {}, env = {}, onWrite, limiters, emails = {}, mailer } = {}) {
  const config = loadConfig({ ...validEnv, ...env });
  const repos = { booking: createBookingRepo(ctx.models, ctx.connection), idempotency: createIdempotencyRepo(ctx.models), clients: createClientRepo(ctx.models, ctx.connection), windows: createWindowRepo(ctx.models, ctx.connection), standby: createStandbyRepo(ctx.models, ctx.connection), outbox: createOutboxRepo(ctx.models, ctx.connection), adminReads: createAdminReadRepo(ctx.models), config: createConfigRepo(ctx.models, ctx.connection), problems: createProblemRepo(ctx.models, ctx.connection), regularsLink: createRegularsLinkRepo(ctx.models, ctx.connection) };
  const problems = createProblemService({ repos, clock });
  const availability = createAvailabilityQueries({ repos, clock });
  const catalog = createCatalogQueries({ repos, clock });
  const written = (event) => {
    availability.invalidate(event);
    onWrite?.(event);
  };
  const booking = createBookingService({ repos, clock, config, hooks, onWrite: written });
  const directory = createFakeDirectory({ user_none: 'none@example.com', ...emails });
  const clients = createClientService({ repos, directory, clock, config, bookings: booking, hooks });
  const windows = createWindowService({ repos, clock, hooks });
  const standby = createStandbyService({ repos, clock, hooks });
  const holidays = createHolidayService({ repos, clock, booking });
  const regularsLink = createRegularsLinkService({ repos, clock });
  const notifications = createNotificationService({ repos, clock });
  const adminQueries = createAdminQueries({ repos, clock, problemsUnseen: problems.unseen, holidaysToDecide: holidays.holidaysToDecide });
  const ownerConfig = createConfigService({ repos, clock, hooks, onConfigWrite: () => written({}) });
  const sender = mailer ? (await buildSender(ctx, { mailer, clock })).sender : undefined;
  const services = { booking, clients, windows, standby, holidays, regularsLink, notifications, config: ownerConfig, adminQueries, problems, freed: createFreedQueries({ repos, clock, availability, standby }), idempotencyRepo: repos.idempotency, availability, catalog };
  const built = buildApp({ clock, env, limiters, deps: { outbox: sender, db: ctx.db, services } });
  return { ...built, services, booking, clients, windows, standby, holidays, ownerConfig, directory, availability, clock, sender };
}

// The outbox sender over the test database. The caller supplies the mailer
// (usually createRecorderMailer()); jitter defaults to none for exact delays.
export async function buildSender(ctx, { mailer, clock, instanceId = 'test', random = () => 0, hooks, problems, assetBaseUrl } = {}) {
  const logs = createLogCapture();
  const logger = createLogger({ level: 'info', destination: logs.stream });
  const repo = createOutboxRepo(ctx.models, ctx.connection);
  return { sender: createOutboxSender({ repo, openWindowFacts: createBookingRepo(ctx.models, ctx.connection).openWindowFacts, mailer, clock, logger, instanceId, random, hooks, problems, assetBaseUrl }), logs, repo };
}

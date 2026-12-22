import os from 'node:os';
import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';
import { createClerkAuth } from './lib/clerkAuth.js';
import { systemClock } from './lib/clock.js';
import { createLogger } from './lib/logger.js';
import { allOf, createMemoryLimiter, createUpstashLimiter, withFallback } from './lib/rateLimiters.js';
import { registerModels } from './repositories/models.js';
import { ensureIndexes, migrateReferenceData, seedReferenceData } from './repositories/migrate.js';
import { createBookingRepo } from './repositories/bookingRepo.js';
import { createClientRepo } from './repositories/clientRepo.js';
import { createClerkDirectory } from './lib/clerkDirectory.js';
import { createClientService } from './domain/clientService.js';
import { createStandbyRepo } from './repositories/standbyRepo.js';
import { createStandbyService } from './domain/standbyService.js';
import { createWindowRepo } from './repositories/windowRepo.js';
import { createNotificationService } from './domain/notificationService.js';
import { createWindowService } from './domain/windowService.js';
import { createIdempotencyRepo } from './repositories/idempotencyRepo.js';
import { createBookingService } from './domain/bookingService.js';
import { createOutboxRepo } from './repositories/outboxRepo.js';
import { createConfigRepo } from './repositories/configRepo.js';
import { createConfigService } from './domain/configService.js';
import { createAdminReadRepo } from './repositories/adminReadRepo.js';
import { createHolidayService } from './domain/holidayService.js';
import { createAdminQueries } from './domain/adminQueries.js';
import { createOutboxSender } from './domain/outboxSender.js';
import { createResendMailer } from './lib/resendMailer.js';
import { reconcile } from './domain/reconciliation.js';
import { createAvailabilityQueries } from './domain/availabilityQueries.js';
import { createCatalogQueries } from './domain/catalogQueries.js';
import { createProblemRepo } from './repositories/problemRepo.js';
import { createProblemRecorder } from './domain/problemRecorder.js';
import { createProblemService } from './domain/problemService.js';
import { createFreedQueries } from './domain/freedQueries.js';
import { createRegularsLinkRepo } from './repositories/regularsLinkRepo.js';
import { createRegularsLinkService } from './domain/regularsLinkService.js';
import { createReminderService } from './domain/reminderService.js';
import { createRestoreService } from './domain/restoreService.js';

// Everything createApp needs, built the production way on a connected database:
// models, indexes and seed data first, then repositories and services. server.js
// adds the listener; the startup smoke test calls this directly.
export async function buildServerDeps(config, db, { clock = systemClock, logger = createLogger({ level: config.logLevel }), auth } = {}) {
  const models = registerModels(db.connection);
  await ensureIndexes(models);
  await migrateReferenceData(models, { now: clock.now() });
  await seedReferenceData(models, { timezone: config.salonTimezone });

  const repos = { booking: createBookingRepo(models, db.connection), idempotency: createIdempotencyRepo(models), clients: createClientRepo(models, db.connection), windows: createWindowRepo(models, db.connection), standby: createStandbyRepo(models, db.connection), outbox: createOutboxRepo(models, db.connection), adminReads: createAdminReadRepo(models), config: createConfigRepo(models, db.connection), problems: createProblemRepo(models, db.connection), regularsLink: createRegularsLinkRepo(models, db.connection) };
  // B6c: server-side problems, gathered in memory and written at most every 10 s per kind
  const problems = createProblemRecorder({ repo: repos.problems, clock, logger });
  const problemService = createProblemService({ repos, clock });
  const availability = createAvailabilityQueries({ repos, clock });
  const catalog = createCatalogQueries({ repos, clock });
  const booking = createBookingService({ repos, clock, config, onWrite: availability.invalidate });

  const directory = createClerkDirectory({ secretKey: config.clerk.secretKey });
  const clients = createClientService({ repos, directory, clock, config, bookings: booking });
  const windows = createWindowService({ repos, clock });
  const standby = createStandbyService({ repos, clock });
  const holidays = createHolidayService({ repos, clock, booking });
  const regularsLink = createRegularsLinkService({ repos, clock });
  const notifications = createNotificationService({ repos, clock });
  // Config writes change what every day offers, so the whole availability cache goes (B6B-L)
  const adminQueries = createAdminQueries({ repos, clock, problemsUnseen: problemService.unseen, holidaysToDecide: holidays.holidaysToDecide });
  const ownerConfig = createConfigService({ repos, clock, onConfigWrite: () => availability.invalidate() });

  // Without Resend config (development, tests) no sender is built and rows stay pending
  let outbox = null;
  if (config.resend) {
    outbox = createOutboxSender({ repo: repos.outbox, openWindowFacts: repos.booking.openWindowFacts, mailer: createResendMailer({ ...config.resend }), clock, logger, instanceId: `${os.hostname()}:${process.pid}`, problems, assetBaseUrl: config.email.assetBaseUrl });
  } else {
    logger.warn('email sending disabled: RESEND_API_KEY not set');
  }

  const jobs = [];
  if (outbox) jobs.push({ name: 'outbox-poll', everyMs: 60_000, run: () => outbox.runOnce() });
  const reminders = createReminderService({ repos, clock });
  jobs.push(
    // Day-before reminders from 10:00 salon time; the sender delivers them at once
    {
      name: 'reminders',
      everyMs: 300_000,
      run: async () => {
        const { queued } = await reminders.queueDue();
        if (queued > 0) outbox?.kick();
      },
    },
    { name: 'standby-sweep', everyMs: 3_600_000, run: () => standby.sweep() },
    // Public holidays: at start-up and every 6 h, closing the fixed holidays ahead of the horizon
    { name: 'holidays', everyMs: 21_600_000, runAtStart: true, run: () => holidays.ensureClosures() },
    { name: 'hold-sweep', everyMs: 3_600_000, run: () => booking.sweepExpiredHolds() },
    {
      name: 'reconcile',
      everyMs: 86_400_000,
      run: async () => {
        const report = await reconcile({ models, now: clock.now() });
        const counts = { missingClaims: report.missingClaims.length, orphanClaims: report.orphanClaims.length };
        if (report.count > 0) logger.warn({ job: 'reconcile', ...counts }, 'reconciliation found problems');
        else logger.info({ job: 'reconcile', ...counts }, 'reconciliation clean');
      },
    },
  );

  const memory = (limit, windowMs) => createMemoryLimiter({ limit, windowMs, clock });
  const perMinute = (limit) => memory(limit, 60_000);
  // Counted across instances in Upstash; per instance without it (development,
  // tests) and, unless failClosed, while it is down (OD-9).
  const redis = config.upstash ? new Redis(config.upstash) : null;
  const shared = ({ limit, window, windowMs, prefix, failClosed = false }) =>
    redis
      ? withFallback({
          primary: createUpstashLimiter({ ratelimit: new Ratelimit({ redis, limiter: Ratelimit.fixedWindow(limit, window), prefix }) }),
          fallback: failClosed ? undefined : memory(limit, windowMs),
          failClosed,
          logger,
          clock,
        })
      : memory(limit, windowMs);
  // Keyed writes: 10 a minute and 30 an hour per user (04 §7). Every booking and
  // cancel emails the owner, so the hourly cap bounds what one account can send.
  const write = allOf(
    shared({ limit: 10, window: '60 s', windowMs: 60_000, prefix: 'teion:write' }),
    shared({ limit: 30, window: '1 h', windowMs: 3_600_000, prefix: 'teion:write-hour' }),
  );
  // Applications: 3 a day per user. Fails closed (503) if Upstash is down, so an
  // outage cannot lift the limit.
  const application = shared({ limit: 3, window: '1 d', windowMs: 86_400_000, prefix: 'teion:apply', failClosed: true });

  return {
    config,
    logger,
    clock,
    db,
    outbox,
    jobs,
    problems,
    auth: auth ?? createClerkAuth({ secretKey: config.clerk.secretKey, jwtKey: config.clerk.jwtKey, authorizedParties: config.frontendOrigins, logger }),
    // In-memory read limits from 04 §7. Public reads are per address, and a phone company puts many customers behind one
    limiters: { health: perMinute(120), public: perMinute(300), me: perMinute(60), admin: perMinute(300), write, application },
    services: { restore: createRestoreService({ repos, directory, clients, ownerConfig }), booking, clients, windows, standby, holidays, regularsLink, notifications, config: ownerConfig, adminQueries, problems: problemService, freed: createFreedQueries({ repos, clock, availability, standby }), idempotencyRepo: repos.idempotency, availability, catalog },
  };
}

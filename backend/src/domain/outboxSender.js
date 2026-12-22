import { randomUUID } from 'node:crypto';
import { eligibilityOf } from './eligibility.js';
import { renderEmail } from './emailTemplates.js';
import { salonDateOf } from './time.js';
import { MailerError } from '../lib/resendMailer.js';

export const LEASE_MS = 120_000;
// Delays after the 1st..5th failed send; the 6th failed send is final
export const RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
export const BACKOFF_MS = [60_000, 300_000, 1_800_000, 7_200_000, 21_600_000];

// Delivers outbox rows. Only a MailerError is settled; any other error leaves
// the row 'processing' so the lease recovers it (a crash looks the same).
// Logs carry the outbox id, event type and outcome only, never addresses or bodies.
// openWindowFacts: the booking repo's, so the approval email and GET /me give the same answer.
export function createOutboxSender({ repo, openWindowFacts, mailer, clock, logger, instanceId, random = Math.random, hooks = {}, problems, assetBaseUrl = null }) {
  let draining = null;
  let again = false;

  async function load(row) {
    if (row.eventType.startsWith('appointment.')) {
      const appointment = await repo.findAppointment(row.templateData?.appointmentId);
      const client = appointment ? await repo.findClient(appointment.clientId) : null;
      return { appointment, client };
    }
    return { appointment: null, client: await repo.findClient(row.templateData?.clientId) };
  }

  function skipReason(row, { appointment, client }, settings) {
    const needsAppointment = row.eventType.startsWith('appointment.');
    if (!client || (needsAppointment && !appointment)) return 'missing_record';
    // Reminders (R-D): written at send time, so never about a visit that changed
    if (row.eventType === 'appointment.reminder') {
      if (appointment.status !== 'confirmed') return 'cancelled_before_send';
      if (new Date(appointment.startAt).toISOString() !== row.templateData?.startAt) return 'moved_before_send';
      if (appointment.startAt <= clock.now()) return 'started_before_send';
      // A retry past midnight would say "tomorrow" on the day itself (design: no same-day reminder)
      if (settings?.timezone && salonDateOf(clock.now(), settings.timezone) >= appointment.salonDate) return 'too_late';
      if (settings?.remindersEnabled === false) return 'reminders_off';
    }
    if ((row.eventType === 'appointment.created' || row.eventType === 'appointment.rescheduled') && appointment.status === 'cancelled') return 'cancelled_before_send';
    if (row.recipient.kind === 'client' && client.anonymizedAt) return 'recipient_erased';
    return null;
  }

  // The approval email says whether they can book, as of now: a new client needs an open window with a place
  async function eligibilityFor(row, client, settings) {
    if (row.eventType !== 'client.approved') return null;
    const window = client.tier === 'new' ? await openWindowFacts(clock.now(), undefined, client._id) : null;
    return eligibilityOf({ client, window, upcomingCount: 0, settings: settings ?? {} });
  }

  async function settle(row, leaseOwner, set, outcome, level = 'info') {
    const kept = set.status === 'sent' || set.status === 'skipped' ? { ...set, expireAt: new Date(clock.now().getTime() + RETENTION_MS) } : set;
    const matched = await repo.settle({ id: row._id, leaseOwner, set: kept });
    if (!matched) logger.warn({ outboxId: String(row._id), eventType: row.eventType, outcome }, 'outbox settle matched nothing: lease was taken over');
    else logger[level]({ outboxId: String(row._id), eventType: row.eventType, outcome }, 'outbox row settled');
  }

  async function processRow(row, leaseOwner) {
    // Reclaimed after crashes past the 6-send budget: a poison row must end
    if (row.attempts > BACKOFF_MS.length + 1) {
      return settle(row, leaseOwner, { status: 'dead', lastError: 'too_many_attempts' }, 'dead:too_many_attempts', 'warn');
    }
    const state = await load(row);
    const settings = await repo.loadSettings();
    const reason = skipReason(row, state, settings);
    // An erased client's address isn't kept in the skipped row (a reminder can be queued just before the erase)
    const forget = reason === 'recipient_erased' ? { 'recipient.email': null } : {};
    if (reason) return settle(row, leaseOwner, { status: 'skipped', lastError: reason, ...forget }, `skipped:${reason}`);

    const eligibility = await eligibilityFor(row, state.client, settings);
    let message;
    try {
      message = renderEmail({
        eventType: row.eventType,
        recipientKind: row.recipient.kind,
        appointment: state.appointment,
        client: state.client,
        eligibility,
        salonPhone: settings?.salonPhone,
        zone: settings?.timezone,
        assetBaseUrl,
      });
    } catch {
      return settle(row, leaseOwner, { status: 'dead', lastError: 'render_failed' }, 'dead:render_failed', 'warn');
    }

    try {
      await hooks.beforeSend?.(row);
      const result = await mailer.send({ to: row.recipient.email, ...message, idempotencyKey: row.sendRound ? `${row.dedupeKey}:r${row.sendRound}` : row.dedupeKey });
      await hooks.afterSend?.(row);
      return settle(row, leaseOwner, { status: 'sent', providerMessageId: result.id, sentAt: clock.now(), lastError: null }, 'sent');
    } catch (err) {
      if (!(err instanceof MailerError)) throw err;
      const lastError = `${err.kind}${err.status ? ` ${err.status}` : ''}`;
      // The email service refusing our key is a setup problem the owner should see (B6c)
      if (err.status === 401 || err.status === 403) problems?.record({ kind: 'email_key', area: 'email service', errName: err.name, errCode: String(err.status) });
      if (err.kind === 'already_sent') return settle(row, leaseOwner, { status: 'sent', providerMessageId: null, sentAt: clock.now(), lastError: 'already_sent 409' }, 'already_sent');
      if (err.kind === 'permanent' || row.attempts > BACKOFF_MS.length) {
        return settle(row, leaseOwner, { status: 'dead', lastError }, `dead:${lastError}`, 'warn');
      }
      const delay = Math.round(BACKOFF_MS[row.attempts - 1] * (1 + 0.1 * random()));
      const configError = err.status === 401 || err.status === 403;
      return settle(row, leaseOwner, { status: 'pending', nextAttemptAt: new Date(clock.now().getTime() + delay), lastError }, `retry:${lastError}`, configError ? 'error' : 'warn');
    }
  }

  async function runOnce({ max = 20 } = {}) {
    let processed = 0;
    while (processed < max) {
      const leaseOwner = `${instanceId}:${randomUUID()}`;
      const row = await repo.claimNext({ now: clock.now(), leaseOwner, leaseMs: LEASE_MS });
      if (!row) break;
      await processRow(row, leaseOwner);
      processed += 1;
    }
    return { processed };
  }

  function kick() {
    if (draining) {
      again = true;
      return;
    }
    draining = (async () => {
      try {
        do {
          again = false;
          let batch;
          do {
            batch = await runOnce();
          } while (batch.processed > 0);
        } while (again);
      } catch (err) {
        logger.error({ errName: err?.name, errCode: err?.code }, 'outbox drain failed');
        problems?.record({ kind: 'email_queue', area: 'email queue', errName: err?.name ?? null, errCode: err?.code == null ? null : String(err.code) });
      } finally {
        draining = null;
        // A kick that arrived during a failed drain is not dropped
        if (again) kick();
      }
    })();
  }

  async function idle() {
    while (draining) await draining;
  }

  return { runOnce, kick, idle };
}

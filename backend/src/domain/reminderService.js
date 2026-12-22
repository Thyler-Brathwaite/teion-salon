import { outboxRow } from './records.js';
import { REMINDER_LOCAL_TIME } from './settings.js';
import { addDays, salonDateOf, toInstant } from './time.js';

// Day-before reminders (reminders plan, Task 1). From 10:00 salon time it queues one
// outbox row per confirmed visit on the next calendar day whose client has an email
// and whose time was set before that 10:00. It writes only outbox rows; the unique
// dedupeKey makes repeats and a second instance harmless. The email is written at
// send time, where a cancelled, moved or started visit is skipped (outboxSender).
export function createReminderService({ repos, clock }) {
  async function queueDue() {
    const now = clock.now();
    const settings = await repos.outbox.loadSettings();
    if (!settings || settings.remindersEnabled === false) return { queued: 0 };
    const zone = settings.timezone;
    const today = salonDateOf(now, zone);
    const sendFrom = toInstant(today, REMINDER_LOCAL_TIME, zone);
    if (now < sendFrom) return { queued: 0 };

    const visits = (await repos.outbox.reminderCandidates({ salonDate: addDays(today, 1), now })).filter((visit) => {
      const setAt = visit.rescheduleHistory?.at(-1)?.at ?? visit.createdAt;
      return setAt < sendFrom;
    });
    if (visits.length === 0) return { queued: 0 };

    const clients = new Map((await repos.outbox.findClientsByIds([...new Set(visits.map((v) => String(v.clientId)))])).map((c) => [String(c._id), c]));
    const rows = visits.flatMap((visit) => {
      const client = clients.get(String(visit.clientId));
      if (!client?.email || client.anonymizedAt) return [];
      const startAt = visit.startAt.toISOString();
      return [
        outboxRow({
          eventType: 'appointment.reminder',
          dedupeKey: `appointment.reminder:${visit._id}:${startAt}:client`,
          kind: 'client',
          email: client.email,
          templateData: { appointmentId: String(visit._id), startAt },
          now,
        }),
      ];
    });
    return { queued: await repos.outbox.insertIfNew(rows) };
  }

  return { queueDue };
}

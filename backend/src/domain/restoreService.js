import { randomUUID } from 'node:crypto';

// The horizon is at most 12 months; the settings screen takes 7 days at most, so it can't be mistaken for a choice
const PAUSED_NOTICE_MINUTES = 366 * 24 * 60;

// A snapshot brings back people who deleted their account after it was taken (02 §4, 07 FM-15). Clerk keeps the
// accounts, so it knows who is really gone: anyone linked to an account it no longer has is erased again, by the
// same path as its user.deleted webhook.
export function createRestoreService({ repos, directory, clients, ownerConfig }) {
  return {
    // Until the bookings made since the snapshot are put back, their times look free and cancelled visits look
    // booked. So nobody books online (a notice longer than any horizon; the owner can still book, with a reason)
    // and no reminders go out. Returns the settings to put back, or null when it was paused already.
    async pauseBookings() {
      const { version, minNoticeMinutes, remindersEnabled } = await ownerConfig.getSettings();
      if (minNoticeMinutes === PAUSED_NOTICE_MINUTES) return null;
      await ownerConfig.updateSettings({ actor: { type: 'system' }, version, fields: { minNoticeMinutes: PAUSED_NOTICE_MINUTES, remindersEnabled: false }, requestId: randomUUID() });
      return { minNoticeMinutes, remindersEnabled };
    },

    // Counts by default; apply erases. Refuses when so many look gone that the likelier story is the wrong
    // Clerk account (a test key against the live database), unless allowMany says otherwise.
    async reapplyErasures({ apply = false, allowMany = false } = {}) {
      const linked = await repos.clients.linkedClerkUserIds();
      // Everyone is looked up before anyone is erased, so a failure half-way erases nobody
      const existing = await directory.existingUserIds(linked);
      const gone = linked.filter((id) => !existing.has(id));
      const result = { checked: linked.length, missing: gone.length, erased: 0, refused: false };

      const many = gone.length > 3 && gone.length > linked.length * 0.2;
      const everyone = linked.length > 1 && gone.length === linked.length;
      if ((many || everyone) && !allowMany) return { ...result, refused: true };
      if (!apply) return result;

      const run = randomUUID();
      for (const id of gone) {
        await clients.applyClerkEvent({ eventId: `restore:${run}:${id}`, event: { type: 'user.deleted', data: { id } }, requestId: run });
        result.erased += 1;
      }
      return result;
    },
  };
}

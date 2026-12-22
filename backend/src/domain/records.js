// Row builders shared by the domain services. Pure: time is passed in.
export const auditRow = ({ now, actor, action, entityType, entityId, changes, requestId }) => ({
  at: now,
  actor: { type: actor.type, clerkUserId: actor.clerkUserId },
  action,
  entityType,
  entityId,
  changes,
  requestId: requestId ?? null,
});

export const outboxRow = ({ eventType, dedupeKey, kind, email, templateData, now }) => ({
  eventType,
  dedupeKey,
  recipient: { kind, email },
  templateData,
  nextAttemptAt: now,
});

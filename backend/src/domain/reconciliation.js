import { claimKeys } from './claims.js';

// Read-only integrity check (03 §5, 07 FM-14): every live reservation has
// exactly its claims, and every claim has a live holder. It reports problems
// for the owner dashboard and the log; it never deletes or repairs anything.
export async function reconcile({ models, now, granularityMinutes = 15, hooks = {} }) {
  const { Appointment, Closure, OwnerHold, SlotClaim } = models;
  // One snapshot for all four reads, so a write committed between them can't
  // show up as an orphan or a missing claim. Equality filters only, split by
  // time in code: sanitizeFilter rejects untrusted operators, and the domain
  // layer doesn't import Mongoose. Sequential: the first read on a snapshot
  // session fixes its read time.
  const session = await SlotClaim.db.startSession({ snapshot: true });
  let confirmed, closures, activeHolds, claims;
  try {
    confirmed = await Appointment.find({ status: 'confirmed' }, { startAt: 1, blockEndAt: 1 }, { session }).lean();
    await hooks.afterAppointmentsRead?.();
    closures = await Closure.find({}, { startAt: 1, endAt: 1 }, { session }).lean();
    activeHolds = await OwnerHold.find({ status: 'active' }, { startAt: 1, blockEndAt: 1, expiresAt: 1 }, { session }).lean();
    claims = await SlotClaim.find({}, { slotStart: 1, holderType: 1, holderId: 1, expiresAt: 1 }, { session }).lean();
  } finally {
    await session.endSession();
  }
  const appointments = confirmed.filter((a) => a.blockEndAt > now);
  const holds = activeHolds.filter((h) => h.expiresAt > now);

  // holderType:holderId → expected slotStart times
  const expected = new Map();
  const expect = (holderType, id, startAt, endAt) =>
    expected.set(`${holderType}:${id}`, { holderType, holderId: String(id), keys: new Set(claimKeys(startAt, endAt, granularityMinutes).map((d) => d.getTime())) });
  for (const a of appointments) expect('appointment', a._id, a.startAt, a.blockEndAt);
  for (const c of closures) expect('block', c._id, c.startAt, c.endAt);
  for (const h of holds) expect('owner_hold', h._id, h.startAt, h.blockEndAt);

  // A confirmed appointment that has ended keeps its claims until its outcome
  // is recorded, so its claims are not orphans even though none are expected.
  const finished = new Set(confirmed.filter((a) => a.blockEndAt <= now).map((a) => String(a._id)));

  const seen = new Map();
  const orphanClaims = [];
  for (const claim of claims) {
    const id = String(claim.holderId);
    // Expired hold claims are cleared lazily before the next claim insert
    if (claim.holderType === 'owner_hold' && claim.expiresAt && claim.expiresAt <= now) continue;
    if (claim.holderType === 'appointment' && finished.has(id)) continue;
    const holder = expected.get(`${claim.holderType}:${id}`);
    const at = claim.slotStart.getTime();
    if (!holder || !holder.keys.has(at)) {
      orphanClaims.push(String(claim._id));
      continue;
    }
    if (!seen.has(holder)) seen.set(holder, new Set());
    seen.get(holder).add(at);
  }

  const missingClaims = [];
  for (const holder of expected.values()) {
    const have = seen.get(holder) ?? new Set();
    const missing = [...holder.keys].filter((t) => !have.has(t)).map((t) => new Date(t));
    if (missing.length) missingClaims.push({ holderType: holder.holderType, holderId: holder.holderId, missing });
  }

  return { missingClaims, orphanClaims, count: missingClaims.length + orphanClaims.length };
}

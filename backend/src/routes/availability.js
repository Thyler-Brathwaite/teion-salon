import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { Id, Instant, LengthMinutes, LocalDate, oneOfServiceIdOrIds, ServiceIds } from './schemas.js';

// Advisory availability (04 §2), mounted at /availability for signed-in users.
// The booking transaction always revalidates.
export function availabilityRouter({ availability }) {
  const router = Router();

  router.get('/day', validate({ query: z.strictObject({ serviceId: Id, date: LocalDate }) }), async (req, res) => {
    const { date, timezone, startTimes } = await availability.day({ serviceId: req.valid.query.serviceId, date: req.valid.query.date });
    res.json({ date, timezone, startTimes: startTimes.map(({ startAt, localTime }) => ({ startAt: startAt.toISOString(), localTime })) });
  });

  const Month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use the format YYYY-MM');
  router.get('/month', validate({ query: z.strictObject({ serviceId: Id, month: Month }) }), async (req, res) => {
    res.json(await availability.month({ serviceId: req.valid.query.serviceId, month: req.valid.query.month }));
  });

  return router;
}

// The owner's views (B6B-E, B6B-M), mounted under /admin (owner guard in app.js)
export function adminAvailabilityRouter({ availability }) {
  const router = Router();
  const iso = (d) => d.toISOString();

  // P1-I: serviceIds=a,b and lengthMinutes, so the times Teion sees fit what he'll book
  const dayQuery = z
    .strictObject({
      serviceId: Id.optional(),
      serviceIds: z
        .string()
        .transform((value) => value.split(','))
        .pipe(ServiceIds)
        .optional(),
      lengthMinutes: z.coerce.number().pipe(LengthMinutes).optional(),
      date: LocalDate,
    })
    .superRefine(oneOfServiceIdOrIds);
  router.get('/availability/day', validate({ query: dayQuery }), async (req, res) => {
    const q = req.valid.query;
    const { date, timezone, starts, service } = await availability.adminDay({ serviceIds: q.serviceIds ?? [q.serviceId], lengthMinutes: q.lengthMinutes ?? null, date: q.date });
    res.json({
      date,
      timezone,
      service: { id: String(service._id), durationMinutes: service.durationMinutes, bufferAfterMinutes: service.bufferAfterMinutes },
      starts: starts.map((s) => ({ startAt: iso(s.startAt), localTime: s.localTime, blockedBy: s.blockedBy })),
    });
  });

  const nextQuery = z
    .strictObject({
      serviceId: Id.optional(),
      serviceIds: z
        .string()
        .transform((value) => value.split(','))
        .pipe(ServiceIds)
        .optional(),
      lengthMinutes: z.coerce.number().pipe(LengthMinutes).optional(),
      from: Instant.optional(),
      count: z.coerce.number().int().min(1).max(20).default(6),
    })
    .superRefine(oneOfServiceIdOrIds);
  router.get('/availability/next', validate({ query: nextQuery }), async (req, res) => {
    const q = req.valid.query;
    const { timezone, starts } = await availability.nextOpenings({ serviceIds: q.serviceIds ?? [q.serviceId], lengthMinutes: q.lengthMinutes ?? null, from: q.from, count: q.count });
    res.json({ timezone, starts: starts.map((s) => ({ startAt: iso(s.startAt), localTime: s.localTime, date: s.date })) });
  });

  return router;
}

import { AppError } from '../lib/errors.js';

const hasBody = (req) => Number(req.get('content-length') ?? 0) > 0 || req.get('transfer-encoding') !== undefined;

// Writes that carry a body must send JSON (415 otherwise). Bodiless writes are fine.
export function requireJson(req, res, next) {
  if (hasBody(req) && !req.is('application/json')) {
    throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Requests must be sent as JSON.');
  }
  next();
}

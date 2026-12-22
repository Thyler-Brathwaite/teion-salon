import { AppError, notFound, serviceUnavailable } from '../lib/errors.js';

const DATABASE_UNAVAILABLE = new Set([
  'MongoServerSelectionError',
  'MongooseServerSelectionError',
  'MongoNetworkError',
  'MongoNetworkTimeoutError',
  'MongoNotConnectedError',
]);

// Client errors raised before any handler runs: the body parser types its own
// (unsupported charset or encoding, aborted upload), the router marks a
// %-escape in a path parameter it can't decode.
const isClientError = (err) => (typeof err.type === 'string' || err instanceof URIError) && err.status >= 400 && err.status < 500;

function toAppError(err) {
  if (err instanceof AppError) return err;
  if (err.type === 'entity.too.large') return new AppError(413, 'PAYLOAD_TOO_LARGE', 'The request is too large.');
  if (err.type === 'entity.parse.failed') {
    return new AppError(400, 'VALIDATION_FAILED', 'The request body is not valid JSON.', { fields: [] });
  }
  if (isClientError(err)) {
    if (err.status === 415) return new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Requests must be sent as JSON.');
    return new AppError(400, 'VALIDATION_FAILED', 'Some of the information sent is not valid.', { fields: [] });
  }
  if (DATABASE_UNAVAILABLE.has(err.name)) return serviceUnavailable();
  return null;
}

// Driver and schema errors quote stored values in their text (an E11000 names
// the duplicate email, a CastError the value), so only their name, code and
// stack frames are logged (07 §5.9).
const QUOTES_VALUES = /^(Mongo|Mongoose|ValidationError$|ValidatorError$|CastError$)/;
const loggable = (err) =>
  QUOTES_VALUES.test(err?.name ?? '') ? { name: err.name, code: err.code, keyPattern: err.keyPattern, stack: err.stack?.split('\n').slice(1).join('\n') } : err;

export function notFoundHandler(req, res, next) {
  next(notFound());
}

// The route pattern for the problems store (F7B-B): ids, numbers and anything unusual in a
// path segment become ":id", so one route is one row and no stored value leaks into it.
const PLAIN_SEGMENT = /^[a-z][a-z-]{0,29}$/;
export const areaOf = (req) => {
  const path = (req.originalUrl ?? req.url ?? '').split('?')[0];
  const segments = path.split('/').slice(1, 9).map((s) => (s === '' || PLAIN_SEGMENT.test(s) || s === 'v1' ? s : ':id'));
  return `${req.method} /${segments.join('/')}`;
};

function recordProblem(problems, req, appError, err) {
  if (!problems || appError.status < 500) return;
  try {
    const unknown = appError.code === 'INTERNAL';
    problems.record({
      kind: unknown ? 'server_error' : 'unavailable',
      area: areaOf(req),
      errName: err?.name ?? null,
      errCode: unknown ? (err?.code == null ? null : String(err.code)) : appError.code,
      actorId: req.auth?.userId,
      requestId: req.id,
    });
  } catch {
    // recording never changes the answer
  }
}

// One place turns every error into the 04 §1 envelope. Unknown errors are logged
// and answered with a generic 500; no messages, stacks or database text leak (SEC-04).
// 5xx answers are also counted in the problems store (B6c), never 4xx.
export function createErrorHandler({ problems } = {}) {
  return function errorHandler(err, req, res, next) {
    if (res.headersSent) return next(err);
    let appError = toAppError(err);
    if (!appError) {
      req.log.error({ err: loggable(err) }, 'unhandled error');
      appError = new AppError(500, 'INTERNAL', 'Something went wrong. Please try again.');
    } else if (appError.status >= 500) {
      req.log.warn({ code: appError.code, cause: err.name }, 'request failed');
    }
    recordProblem(problems, req, appError, err);
    const body = { code: appError.code, message: appError.message, requestId: req.id };
    if (appError.details !== undefined) body.details = appError.details;
    res.status(appError.status).json({ error: body });
  };
}

export const errorHandler = createErrorHandler();

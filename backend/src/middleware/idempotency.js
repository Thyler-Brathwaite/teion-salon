import { createHash } from 'node:crypto';
import { domainError } from '../domain/domainErrors.js';
import { stable } from '../lib/stable.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// The same parsed request always hashes the same, however the client spelled it
const requestHashOf = (req) =>
  createHash('sha256')
    .update(JSON.stringify([req.method, req.baseUrl + req.route.path, stable(req.params), stable(req.valid?.body ?? {})]))
    .digest('hex');

const invalidKey = () =>
  domainError('VALIDATION_FAILED', {
    fields: [{ location: 'header', path: 'Idempotency-Key', message: 'A UUID Idempotency-Key header is required' }],
  });

// Placed after validate() and after auth. Transactional handlers call
// req.idempotency.complete(status, body, session) inside their transaction.
// Anything else under 500 is stored once the response is sent; 5xx is released.
export function idempotency({ repo, clock }) {
  return async (req, res, next) => {
    const key = req.get('Idempotency-Key');
    if (!key || !UUID.test(key)) throw invalidKey();

    const scope = req.auth.userId;
    const started = await repo.begin({ scope, key, requestHash: requestHashOf(req), now: clock.now() });
    if (started.outcome === 'replay') {
      res.status(started.record.responseStatus).json(started.record.responseBody);
      return;
    }
    if (started.outcome === 'reused') throw domainError('IDEMPOTENCY_KEY_REUSED');
    if (started.outcome === 'in_progress') throw domainError('REQUEST_IN_PROGRESS');

    const { leaseToken } = started;
    const state = { completed: false, body: undefined };
    req.idempotency = {
      async complete(status, body, session) {
        await repo.complete({ scope, key, leaseToken, status, body }, session);
        state.completed = true;
      },
    };

    const json = res.json.bind(res);
    res.json = (body) => {
      state.body = body;
      return json(body);
    };
    res.on('finish', () => {
      // A 2xx after an in-transaction completion is already stored. Anything else
      // is settled here: a completion written by an attempt whose commit failed
      // was rolled back with it, so 'completed' alone can't be trusted. Both
      // calls are fenced (leaseToken + in_progress), so if the record really is
      // completed they match nothing, which is expected.
      if (state.completed && res.statusCode < 400) return;
      const done =
        res.statusCode >= 500
          ? repo.release({ scope, key, leaseToken })
          : repo.complete({ scope, key, leaseToken, status: res.statusCode, body: state.body });
      done.catch((err) => {
        if (err.code !== 'REQUEST_IN_PROGRESS') req.log.warn({ code: err.code, name: err.name }, 'idempotency record not updated');
      });
    });
    next();
  };
}

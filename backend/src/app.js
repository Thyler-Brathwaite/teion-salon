import { createHash, randomUUID } from 'node:crypto';
import express, { Router } from 'express';
import helmet from 'helmet';
import { emailAssetsRouter } from './routes/emailAssets.js';
import cors from 'cors';
import { pinoHttp } from 'pino-http';
import { requireOwner, requireUser } from './middleware/auth.js';
import { byIp, byUser, rateLimit } from './middleware/rateLimit.js';
import { requireJson } from './middleware/requireJson.js';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { proxyHop } from './lib/proxyHops.js';
import { healthRouter } from './routes/health.js';
import { defaultRouters } from './routes/index.js';
import { clerkWebhookRouter } from './routes/webhooks.js';

const hashUserId = (userId) => createHash('sha256').update(userId).digest('hex').slice(0, 12);

function requestId(req, res, next) {
  req.id = randomUUID();
  res.set('X-Request-Id', req.id);
  next();
}

const rateLimitPaths = (paths, limiter) => (req, res, next) => (paths.includes(req.path) ? limiter(req, res, next) : next());

// Kicks the email sender after a successful write, once the response is sent. Never awaited.
function kickOutbox(outbox) {
  return (req, res, next) => {
    res.on('finish', () => {
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && res.statusCode < 400) outbox.kick();
    });
    next();
  };
}

function requestLogger(logger, ownerUserIds) {
  // The actor is known only once auth has run, so it goes on the completion
  // line. (customProps also runs at the start, adding a second "actor" key.)
  const withActor = (req, line) => {
    const userId = req.auth?.userId;
    if (!userId) return { ...line, actor: 'anonymous' };
    return { ...line, actor: ownerUserIds.includes(userId) ? 'owner' : 'user', userHash: hashUserId(userId) };
  };
  return pinoHttp({
    logger,
    genReqId: (req) => req.id,
    // Only the path is logged: query strings may carry tokens, and headers carry credentials
    serializers: {
      req: (req) => ({ id: req.id, method: req.method, url: req.url.split('?')[0] }),
      res: (res) => ({ statusCode: res.statusCode }),
    },
    customSuccessObject: (req, res, line) => withActor(req, line),
    customErrorObject: (req, res, err, line) => withActor(req, line),
  });
}

// deps: { config, logger, auth, db, clock, limiters: { health, public, me, admin, write }, services?, routers? }
// Tests build several instances against one database, with fakes where needed.
export function createApp(deps) {
  const { config, logger, auth, db, clock, limiters } = deps;
  if (config.nodeEnv === 'production' && auth.kind === 'fake') {
    throw new Error('The fake auth adapter cannot be used in production (AUTH-11).');
  }
  const routers = { ...defaultRouters(deps), ...deps.routers };

  const app = express();
  app.disable('x-powered-by');
  // How many proxies stand in front of us (Cloudflare and Render in production). Exactly right, req.ip is the real
  // client and X-Forwarded-For can't be forged; too low, strangers share one address and its rate limit.
  // LOG_LEVEL=debug logs the number this host needs (proxyHop).
  app.set('trust proxy', config.trustProxyHops);

  app.use(requestId);
  if (deps.outbox) app.use(kickOutbox(deps.outbox));
  app.use(requestLogger(logger, config.ownerUserIds));
  if (logger.isLevelEnabled('debug')) {
    app.use((req, res, next) => {
      logger.debug({ requestId: req.id, proxyHop: proxyHop(req.get('x-forwarded-for'), req.get('cf-connecting-ip')) }, 'proxy hop');
      next();
    });
  }
  app.use(helmet());
  // The emails' logo: public, before the JSON rule and outside the API
  app.use(emailAssetsRouter());
  app.use(
    cors({
      origin: config.frontendOrigins,
      credentials: false,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key'],
      exposedHeaders: ['X-Request-Id', 'Retry-After'],
      maxAge: 600,
    }),
  );
  // Signed by Clerk, not by a user: it needs the raw body, so it sits before the JSON parser
  if (deps.services?.clients) {
    app.use('/api/v1/webhooks/clerk', express.raw({ type: 'application/json', limit: '64kb' }), clerkWebhookRouter({ clients: deps.services.clients, webhookSecret: config.clerk.webhookSecret }));
  }
  app.use(requireJson);
  app.use(express.json({ limit: '20kb' }));

  const api = Router();
  // Its own per-IP limit: Render's checker never gets near it, but a bot hammering it is cut off
  api.use(rateLimitPaths(['/health', '/ready'], rateLimit({ limiter: limiters.health, key: byIp, clock })));
  api.use(healthRouter({ db }));
  api.use('/me', requireUser(auth), rateLimit({ limiter: limiters.me, key: byUser, clock }), routers.me);
  api.use(
    '/admin',
    requireUser(auth),
    requireOwner(config.ownerUserIds),
    rateLimit({ limiter: limiters.admin, key: byUser, clock }),
    routers.admin,
  );
  api.use('/availability', requireUser(auth), rateLimit({ limiter: limiters.me, key: byUser, clock }), routers.availability);
  api.use(rateLimit({ limiter: limiters.public, key: byIp, clock }), routers.public);
  app.use('/api/v1', api);

  app.use(notFoundHandler);
  app.use(createErrorHandler({ problems: deps.problems }));
  return app;
}

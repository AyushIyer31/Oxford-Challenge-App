import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import type { DB } from './db/db.js';
import { authRoutes } from './routes/auth.js';
import { siteRoutes } from './routes/site.js';
import { actionRoutes } from './routes/actions.js';
import { gatewayRoutes } from './routes/gateway.js';

export interface AppOptions {
  db: DB;
  /** injectable clock for tests / deterministic runs */
  now?: () => Date;
}

export function buildApp(opts: AppOptions): FastifyInstance {
  const app = Fastify({ logger: false });
  const now = opts.now ?? (() => new Date());

  app.register(cors, { origin: true });

  app.decorate('db', opts.db);
  app.decorate('now', now);

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    const statusCode = err.statusCode ?? 500;
    reply.code(statusCode).send({
      error: statusCode === 500 ? 'internal_error' : 'request_failed',
      message: err.message,
    });
  });

  app.get('/api/health', async () => ({ status: 'ok', serverTime: now().toISOString() }));

  app.register(authRoutes);
  app.register(siteRoutes);
  app.register(actionRoutes);
  app.register(gatewayRoutes);

  return app;
}

declare module 'fastify' {
  interface FastifyInstance {
    db: DB;
    now: () => Date;
  }
}

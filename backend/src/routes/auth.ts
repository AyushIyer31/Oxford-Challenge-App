import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { login, logout, requireAuth } from '../services/auth.js';

const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1) });

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/auth/login', async (req, reply) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_request', message: 'Email and password are required.' });
    }
    const authed = login(app.db, parsed.data.email, parsed.data.password);
    if (!authed) {
      return reply.code(401).send({ error: 'invalid_credentials', message: 'Email or password is incorrect.' });
    }
    const { token, ...user } = authed;
    return { token, user };
  });

  app.post('/api/auth/logout', { preHandler: [requireAuth(app.db)] }, async (req) => {
    const header = req.headers.authorization!;
    logout(app.db, header.slice(7));
    return { ok: true };
  });

  app.get('/api/me', { preHandler: [requireAuth(app.db)] }, async (req) => ({ user: req.user }));
}

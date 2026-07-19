import type { FastifyReply, FastifyRequest } from 'fastify';
import type { DB } from '../db/db.js';
import { newToken, verifyPassword } from '../domain/ids.js';
import type { Role, User } from '../domain/types.js';

const SESSION_HOURS = 12;

export interface AuthedUser extends User {
  token: string;
}

export function login(db: DB, email: string, password: string): AuthedUser | null {
  const row = db.prepare(`SELECT * FROM users WHERE email = ?`).get(email) as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;
  if (!verifyPassword(password, row.password_hash as string, row.password_salt as string)) return null;
  const token = newToken();
  const now = new Date();
  db.prepare(`INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)`).run(
    token,
    row.id,
    now.toISOString(),
    new Date(now.getTime() + SESSION_HOURS * 3600_000).toISOString(),
  );
  return {
    id: row.id as string,
    name: row.name as string,
    email: row.email as string,
    role: row.role as Role,
    token,
  };
}

export function userForToken(db: DB, token: string): User | null {
  const row = db
    .prepare(
      `SELECT u.id, u.name, u.email, u.role FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND s.expires_at > ?`,
    )
    .get(token, new Date().toISOString()) as Record<string, unknown> | undefined;
  if (!row) return null;
  return { id: row.id as string, name: row.name as string, email: row.email as string, role: row.role as Role };
}

export function logout(db: DB, token: string): void {
  db.prepare(`DELETE FROM sessions WHERE token = ?`).run(token);
}

declare module 'fastify' {
  interface FastifyRequest {
    user: User;
  }
}

/** Fastify preHandler: require a valid bearer token. */
export function requireAuth(db: DB) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const header = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : null;
    const user = token ? userForToken(db, token) : null;
    if (!user) {
      return reply.code(401).send({
        error: 'unauthenticated',
        message: 'A valid session token is required.',
      });
    }
    req.user = user;
  };
}

/**
 * Server-side role enforcement. Roles are strictly ordered:
 * viewer < operator < manager.
 */
const ROLE_RANK: Record<Role, number> = { viewer: 0, operator: 1, manager: 2 };

export function requireRole(minimum: Role) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    if (ROLE_RANK[req.user.role] < ROLE_RANK[minimum]) {
      return reply.code(403).send({
        error: 'forbidden',
        message: `This action requires the ${minimum} role. Your role is ${req.user.role}.`,
      });
    }
  };
}

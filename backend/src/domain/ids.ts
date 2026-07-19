import { randomBytes, createHash, pbkdf2Sync, timingSafeEqual } from 'node:crypto';

/** Prefixed, sortable-enough unique ids: e.g. "rec_9f2c…" */
export function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${randomBytes(6).toString('hex')}`;
}

export function sha256(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

export function newToken(): string {
  return randomBytes(32).toString('hex');
}

export function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const s = salt ?? randomBytes(16).toString('hex');
  const hash = pbkdf2Sync(password, s, 100_000, 32, 'sha256').toString('hex');
  return { hash, salt: s };
}

export function verifyPassword(password: string, hash: string, salt: string): boolean {
  const candidate = pbkdf2Sync(password, salt, 100_000, 32, 'sha256');
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

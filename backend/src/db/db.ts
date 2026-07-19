import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

export type DB = Database.Database;

/**
 * Open (and migrate) a SymbioOS database.
 * Pass ':memory:' for tests; defaults to backend/data/symbioos.db.
 */
export function openDb(path?: string): DB {
  const dbPath = path ?? join(here, '..', '..', 'data', 'symbioos.db');
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  const schema = readFileSync(join(here, 'schema.sql'), 'utf-8');
  db.exec(schema);
  return db;
}

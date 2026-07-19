import type { DB } from '../db/db.js';
import { newId, sha256 } from '../domain/ids.js';

const GENESIS = 'symbioos-ledger-genesis';

/**
 * Append an entry to the hash-chained Action Ledger.
 * Each entry's hash covers the previous hash, so any tampering with history
 * invalidates every later entry.
 */
export function appendLedger(
  db: DB,
  entry: {
    siteId: string;
    actorId: string | null;
    actorName: string;
    action: string;
    subjectKind: string;
    subjectId: string;
    detail: Record<string, unknown>;
    at?: Date;
  },
): { id: string; hash: string } {
  const last = db
    .prepare(`SELECT hash FROM action_ledger ORDER BY seq DESC LIMIT 1`)
    .get() as { hash: string } | undefined;
  const prevHash = last?.hash ?? GENESIS;
  const id = newId('act');
  const at = (entry.at ?? new Date()).toISOString();
  const detailJson = JSON.stringify(entry.detail);
  const hash = sha256(
    [prevHash, id, entry.siteId, at, entry.actorId ?? '', entry.action, entry.subjectKind, entry.subjectId, detailJson].join('|'),
  );
  db.prepare(
    `INSERT INTO action_ledger (id, site_id, at, actor_id, actor_name, action, subject_kind, subject_id, detail, prev_hash, hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, entry.siteId, at, entry.actorId, entry.actorName, entry.action, entry.subjectKind, entry.subjectId, detailJson, prevHash, hash);
  return { id, hash };
}

/** Verify the whole chain. Returns the first broken seq, or null if intact. */
export function verifyLedger(db: DB): { intact: boolean; brokenAtSeq: number | null; entries: number } {
  const rows = db
    .prepare(`SELECT * FROM action_ledger ORDER BY seq ASC`)
    .all() as Record<string, unknown>[];
  let prev = GENESIS;
  for (const row of rows) {
    const expected = sha256(
      [prev, row.id, row.site_id, row.at, row.actor_id ?? '', row.action, row.subject_kind, row.subject_id, row.detail].join('|'),
    );
    if (expected !== row.hash || row.prev_hash !== prev) {
      return { intact: false, brokenAtSeq: row.seq as number, entries: rows.length };
    }
    prev = row.hash as string;
  }
  return { intact: true, brokenAtSeq: null, entries: rows.length };
}

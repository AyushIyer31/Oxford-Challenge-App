import { describe, it, expect } from 'vitest';
import { testDb, SITE_ID } from './helpers.js';
import { ingestRecord } from '../src/services/ingest.js';
import { appendLedger, verifyLedger } from '../src/services/ledger.js';

const NOW = new Date('2026-06-18T07:00:00.000Z');

const validBatch = {
  external_ref: 'X-1',
  customer_ref: 'Hotel — linen',
  machine_id: 'mach_we1',
  fabric_class: 'polyester',
  mass_kg: 50,
  program: 'standard',
  is_first_wash: false,
  planned_start: '2026-06-18T09:00:00.000Z',
  earliest_start: '2026-06-18T08:00:00.000Z',
  latest_start: '2026-06-18T12:00:00.000Z',
};

describe('ingestion pipeline', () => {
  it('accepts a valid production batch and projects it', () => {
    const db = testDb();
    const result = ingestRecord(
      db,
      { siteId: SITE_ID, source: 'import', kind: 'production_batch', payload: validBatch, recordedAt: NOW.toISOString(), dedupeKey: 'X-1' },
      NOW,
    );
    expect(result.accepted).toBe(true);
    const batch = db.prepare(`SELECT * FROM batches WHERE source_record_id = ?`).get(result.recordId);
    expect(batch).toBeTruthy();
  });

  it('records duplicates with a quality flag and keeps the original authoritative', () => {
    const db = testDb();
    ingestRecord(db, { siteId: SITE_ID, source: 'import', kind: 'production_batch', payload: validBatch, recordedAt: NOW.toISOString(), dedupeKey: 'X-1' }, NOW);
    const dup = ingestRecord(
      db,
      { siteId: SITE_ID, source: 'import', kind: 'production_batch', payload: { ...validBatch, mass_kg: 99 }, recordedAt: NOW.toISOString(), dedupeKey: 'X-1' },
      NOW,
    );
    expect(dup.accepted).toBe(false);
    expect(dup.quality).toBe('duplicate_discarded');
    const batches = db.prepare(`SELECT * FROM batches`).all() as Record<string, unknown>[];
    expect(batches).toHaveLength(1);
    expect(batches[0]!.mass_kg).toBe(50); // original wins
  });

  it('rejects invalid payloads but keeps the attempt in the audit trail', () => {
    const db = testDb();
    const bad = ingestRecord(
      db,
      { siteId: SITE_ID, source: 'import', kind: 'production_batch', payload: { ...validBatch, mass_kg: -5 }, recordedAt: NOW.toISOString(), dedupeKey: 'X-2' },
      NOW,
    );
    expect(bad.accepted).toBe(false);
    expect(bad.quality).toBe('invalid_rejected');
    const record = db.prepare(`SELECT * FROM raw_records WHERE id = ?`).get(bad.recordId) as Record<string, unknown>;
    expect(record.quality).toBe('invalid_rejected');
    expect(record.quality_note).toContain('mass_kg');
    expect(db.prepare(`SELECT COUNT(*) as n FROM batches`).get()).toEqual({ n: 0 });
  });

  it('handles an unknown machine without inventing a schedule entry', () => {
    const db = testDb();
    const result = ingestRecord(
      db,
      { siteId: SITE_ID, source: 'import', kind: 'production_batch', payload: { ...validBatch, machine_id: 'mach_ghost' }, recordedAt: NOW.toISOString(), dedupeKey: 'X-3' },
      NOW,
    );
    expect(result.accepted).toBe(true); // raw evidence retained
    expect(db.prepare(`SELECT COUNT(*) as n FROM batches`).get()).toEqual({ n: 0 });
    const note = db
      .prepare(`SELECT * FROM raw_records WHERE kind = 'projection_error'`)
      .get() as Record<string, unknown>;
    expect(note.quality_note).toContain('mach_ghost');
  });

  it('raw records are append-only at the database level', () => {
    const db = testDb();
    const r = ingestRecord(
      db,
      { siteId: SITE_ID, source: 'import', kind: 'production_batch', payload: validBatch, recordedAt: NOW.toISOString(), dedupeKey: 'X-1' },
      NOW,
    );
    expect(() => db.prepare(`UPDATE raw_records SET payload = '{}' WHERE id = ?`).run(r.recordId)).toThrow(/append-only/);
    expect(() => db.prepare(`DELETE FROM raw_records WHERE id = ?`).run(r.recordId)).toThrow(/append-only/);
  });

  it('creates pending lab results from lab submissions', () => {
    const db = testDb();
    const result = ingestRecord(
      db,
      {
        siteId: SITE_ID,
        source: 'lab',
        kind: 'lab_filter_mass',
        payload: {
          sample_point: 'influent',
          sampled_at: '2026-06-18T10:00:00.000Z',
          analyte: 'microfibre_mass',
          value: 12.4,
          unit: 'mg/L',
          method: 'Gravimetric filtration',
        },
        recordedAt: NOW.toISOString(),
        dedupeKey: 'LAB-1',
      },
      NOW,
    );
    expect(result.accepted).toBe(true);
    const lab = db.prepare(`SELECT * FROM lab_results`).get() as Record<string, unknown>;
    expect(lab.status).toBe('pending');
    expect(lab.value).toBe(12.4);
  });
});

describe('action ledger', () => {
  it('chains hashes and verifies an intact chain', () => {
    const db = testDb();
    appendLedger(db, { siteId: SITE_ID, actorId: 'usr_manager', actorName: 'Priya', action: 'a.one', subjectKind: 's', subjectId: '1', detail: {} });
    appendLedger(db, { siteId: SITE_ID, actorId: 'usr_manager', actorName: 'Priya', action: 'a.two', subjectKind: 's', subjectId: '2', detail: { x: 1 } });
    const check = verifyLedger(db);
    expect(check.intact).toBe(true);
    expect(check.entries).toBe(2);
  });

  it('is append-only at the database level', () => {
    const db = testDb();
    appendLedger(db, { siteId: SITE_ID, actorId: null, actorName: 'system', action: 'a', subjectKind: 's', subjectId: '1', detail: {} });
    expect(() => db.prepare(`UPDATE action_ledger SET action = 'tampered'`).run()).toThrow(/append-only/);
    expect(() => db.prepare(`DELETE FROM action_ledger`).run()).toThrow(/append-only/);
  });
});

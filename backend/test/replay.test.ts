import { describe, it, expect } from 'vitest';
import { testDb, SITE_ID } from './helpers.js';
import {
  startSession,
  tickSession,
  markDivergence,
  activeSession,
  getDataset,
  toSessionTime,
} from '../src/services/replay.js';
import { registerDataset } from '../src/services/replay.js';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const DATASET_PATH = join(here, '..', 'data', 'pilot-dataset-v1.json');
const DATASET_ID = 'pilot-cherwell-2026-06-18-v1';
const T0 = new Date('2026-07-10T09:00:00.000Z');

describe('pilot replay', () => {
  it('ingests catch-up events at start with original timestamps preserved', () => {
    const db = testDb();
    startSession(db, { datasetId: DATASET_ID, siteId: SITE_ID, startedBy: 'usr_manager', now: T0 });

    const records = db
      .prepare(`SELECT * FROM raw_records WHERE replay_dataset_id = ? ORDER BY recorded_at`)
      .all(DATASET_ID) as Record<string, unknown>[];
    expect(records.length).toBeGreaterThan(0);
    // Every replayed record keeps the dataset's original timestamp.
    for (const r of records) {
      expect(r.original_timestamp).toBeTruthy();
      expect(r.source).toBe('replay');
    }
    // Values are copied verbatim: pick a tank reading and compare to the file.
    const dataset = getDataset(DATASET_ID)!;
    const firstTank = dataset.events.find((e) => e.kind === 'tank_level')!;
    const stored = records.find((r) => r.kind === 'tank_level' && r.original_timestamp === firstTank.at)!;
    expect(JSON.parse(stored.payload as string).level_l).toBe(firstTank.payload.level_l);
  });

  it('creates the full batch schedule with mapped times and preserved originals', () => {
    const db = testDb();
    const session = startSession(db, { datasetId: DATASET_ID, siteId: SITE_ID, startedBy: 'usr_manager', now: T0 });
    const batches = db.prepare(`SELECT * FROM batches WHERE site_id = ?`).all(SITE_ID) as Record<string, unknown>[];
    expect(batches).toHaveLength(24);
    // A batch planned at dataset 08:30 maps to T0 + 60 min (anchor 07:30, speed 1).
    const dataset = getDataset(DATASET_ID)!;
    const b1814 = dataset.events.find(
      (e) => e.kind === 'production_batch' && (e.payload as { external_ref: string }).external_ref === 'B-1814',
    )!;
    const expected = toSessionTime(session as never, b1814.payload.planned_start as string).toISOString();
    const row = batches.find((b) => {
      const src = db.prepare(`SELECT payload FROM raw_records WHERE id = ?`).get(b.source_record_id) as {
        payload: string;
      };
      return JSON.parse(src.payload).external_ref === 'B-1814';
    })!;
    expect(row.planned_start).toBe(expected);
    const src = db.prepare(`SELECT payload FROM raw_records WHERE id = ?`).get(row.source_record_id) as {
      payload: string;
    };
    expect(JSON.parse(src.payload)._replay_original_times.planned_start).toBe('2026-06-18T08:30:00.000Z');
  });

  it('streams telemetry as session time advances', () => {
    const db = testDb();
    const session = startSession(db, { datasetId: DATASET_ID, siteId: SITE_ID, startedBy: 'usr_manager', now: T0 });
    const before = (db.prepare(`SELECT COUNT(*) as n FROM raw_records WHERE kind = 'tank_level'`).get() as { n: number }).n;
    tickSession(db, session.id, new Date(T0.getTime() + 30 * 60_000)); // +30 min
    const after = (db.prepare(`SELECT COUNT(*) as n FROM raw_records WHERE kind = 'tank_level'`).get() as { n: number }).n;
    expect(after - before).toBe(6); // 5-minute cadence
  });

  it('stops emitting recorded telemetry after a schedule intervention (divergence)', () => {
    const db = testDb();
    const session = startSession(db, { datasetId: DATASET_ID, siteId: SITE_ID, startedBy: 'usr_manager', now: T0 });
    markDivergence(db, SITE_ID, 'test intervention', new Date(T0.getTime() + 10 * 60_000));
    const result = tickSession(db, session.id, new Date(T0.getTime() + 60 * 60_000));
    expect(result.skipped).toBeGreaterThan(0);
    // No telemetry beyond the divergence dataset time was ingested.
    const s = activeSession(db, SITE_ID)!;
    const late = db
      .prepare(
        `SELECT COUNT(*) as n FROM raw_records
         WHERE replay_dataset_id = ? AND kind IN ('tank_level','flow_reading') AND original_timestamp > ?`,
      )
      .get(DATASET_ID, s.diverged_at_dataset_time) as { n: number };
    expect(late.n).toBe(0);
  });

  it('refuses to re-register a dataset whose contents changed', () => {
    const db = testDb();
    db.prepare(`UPDATE replay_datasets SET checksum = 'tampered' WHERE id = ?`).run(DATASET_ID);
    expect(() => registerDataset(db, DATASET_PATH)).toThrow(/checksum/);
  });

  it('rejects a second concurrent session for the same site', () => {
    const db = testDb();
    startSession(db, { datasetId: DATASET_ID, siteId: SITE_ID, startedBy: 'usr_manager', now: T0 });
    expect(() =>
      startSession(db, { datasetId: DATASET_ID, siteId: SITE_ID, startedBy: 'usr_manager', now: T0 }),
    ).toThrow(/already active/);
  });
});

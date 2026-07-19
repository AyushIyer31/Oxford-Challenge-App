import { openDb, type DB } from '../src/db/db.js';
import { seed } from '../src/db/seed.js';
import { ingestRecord } from '../src/services/ingest.js';
import { SITE } from '../src/db/seedData.js';

export function testDb(): DB {
  const db = openDb(':memory:');
  seed(db);
  return db;
}

export const SITE_ID = SITE.id;

let refCounter = 0;

/** Ingest a valid production batch; returns the accepted record id. */
export function addBatch(
  db: DB,
  overrides: Partial<{
    external_ref: string;
    customer_ref: string;
    machine_id: string;
    fabric_class: string;
    mass_kg: number;
    program: string;
    is_first_wash: boolean;
    planned_start: string;
    earliest_start: string;
    latest_start: string;
  }> = {},
  now?: Date,
): string {
  refCounter += 1;
  const base = new Date('2026-06-18T08:00:00.000Z');
  const payload = {
    external_ref: `T-${refCounter}`,
    customer_ref: 'Test customer — linen',
    machine_id: 'mach_we1',
    fabric_class: 'polyester',
    mass_kg: 50,
    program: 'standard',
    is_first_wash: false,
    planned_start: base.toISOString(),
    earliest_start: new Date(base.getTime() - 3600_000).toISOString(),
    latest_start: new Date(base.getTime() + 4 * 3600_000).toISOString(),
    ...overrides,
  };
  const result = ingestRecord(
    db,
    {
      siteId: SITE_ID,
      source: 'import',
      kind: 'production_batch',
      payload,
      recordedAt: (now ?? new Date('2026-06-18T05:00:00.000Z')).toISOString(),
      dedupeKey: payload.external_ref,
    },
    now ?? new Date('2026-06-18T05:00:00.000Z'),
  );
  if (!result.accepted) throw new Error(`test batch rejected: ${result.reason}`);
  return result.recordId;
}

export function addTankLevel(db: DB, levelL: number, recordedAt: string): string {
  const result = ingestRecord(
    db,
    {
      siteId: SITE_ID,
      source: 'sensor',
      gatewayId: 'gw_tank',
      kind: 'tank_level',
      payload: { level_l: levelL },
      recordedAt,
      dedupeKey: `test-tank-${recordedAt}-${Math.random()}`,
    },
    new Date(recordedAt),
  );
  return result.recordId;
}

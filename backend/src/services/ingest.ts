import { z } from 'zod';
import type { DB } from '../db/db.js';
import { newId } from '../domain/ids.js';

/**
 * All external data enters SymbioOS through this module.
 * Every submission is recorded in append-only raw_records — including
 * rejected and duplicate submissions, which are stored with an explicit
 * quality flag so the audit trail shows what arrived and what was done with it.
 */

export const productionBatchSchema = z.object({
  external_ref: z.string().min(1),
  customer_ref: z.string().min(1),
  machine_id: z.string().min(1),
  fabric_class: z.enum(['polyester', 'poly_cotton', 'cotton', 'microfibre_synthetic', 'acrylic_blend']),
  mass_kg: z.number().positive().max(500),
  program: z.enum(['heavy_soil', 'standard', 'delicate', 'thermal_disinfect']),
  is_first_wash: z.boolean().default(false),
  planned_start: z.string().datetime({ offset: true }),
  earliest_start: z.string().datetime({ offset: true }),
  latest_start: z.string().datetime({ offset: true }),
});

export const tankLevelSchema = z.object({
  level_l: z.number().min(0),
});

export const flowReadingSchema = z.object({
  flow_l_min: z.number().min(0),
  totalizer_l: z.number().min(0).optional(),
});

export const labResultSchema = z.object({
  sample_point: z.enum(['influent', 'effluent']),
  sampled_at: z.string().datetime({ offset: true }),
  analyte: z.literal('microfibre_mass'),
  value: z.number().min(0),
  unit: z.literal('mg/L'),
  method: z.string().min(1),
});

const SCHEMAS: Record<string, z.ZodTypeAny> = {
  production_batch: productionBatchSchema,
  tank_level: tankLevelSchema,
  flow_reading: flowReadingSchema,
  lab_filter_mass: labResultSchema,
};

export interface IngestInput {
  siteId: string;
  source: 'sensor' | 'import' | 'manual' | 'lab' | 'replay';
  gatewayId?: string | null;
  kind: string;
  payload: unknown;
  recordedAt: string;
  dedupeKey?: string | null;
  originalTimestamp?: string | null;
  replayDatasetId?: string | null;
  qualityOverride?: string | null; // e.g. 'out_of_calibration'
}

export interface IngestResult {
  recordId: string;
  accepted: boolean;
  quality: string;
  reason?: string;
}

export function ingestRecord(db: DB, input: IngestInput, now: Date = new Date()): IngestResult {
  const id = newId('raw');
  const receivedAt = now.toISOString();

  // 1. Duplicate check (idempotency key from the source system).
  if (input.dedupeKey) {
    const existing = db
      .prepare(`SELECT id FROM raw_records WHERE site_id = ? AND kind = ? AND dedupe_key = ?`)
      .get(input.siteId, input.kind, input.dedupeKey) as { id: string } | undefined;
    if (existing) {
      db.prepare(
        `INSERT INTO raw_records (id, site_id, source, gateway_id, kind, payload, recorded_at, received_at,
           original_timestamp, replay_dataset_id, dedupe_key, quality, quality_note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'duplicate_discarded', ?)`,
      ).run(
        id,
        input.siteId,
        input.source,
        input.gatewayId ?? null,
        input.kind,
        JSON.stringify(input.payload),
        input.recordedAt,
        receivedAt,
        input.originalTimestamp ?? null,
        input.replayDatasetId ?? null,
        `Duplicate of ${existing.id} (dedupe key ${input.dedupeKey}); original record remains authoritative.`,
      );
      return { recordId: id, accepted: false, quality: 'duplicate_discarded', reason: `Duplicate of ${existing.id}` };
    }
  }

  // 2. Schema validation. Invalid submissions are recorded and rejected.
  const schema = SCHEMAS[input.kind];
  if (schema) {
    const parsed = schema.safeParse(input.payload);
    if (!parsed.success) {
      const reason = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
      db.prepare(
        `INSERT INTO raw_records (id, site_id, source, gateway_id, kind, payload, recorded_at, received_at,
           original_timestamp, replay_dataset_id, dedupe_key, quality, quality_note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'invalid_rejected', ?)`,
      ).run(
        id,
        input.siteId,
        input.source,
        input.gatewayId ?? null,
        input.kind,
        JSON.stringify(input.payload),
        input.recordedAt,
        receivedAt,
        input.originalTimestamp ?? null,
        input.replayDatasetId ?? null,
        reason,
      );
      return { recordId: id, accepted: false, quality: 'invalid_rejected', reason };
    }
  }

  // 3. Accept.
  const quality = input.qualityOverride ?? 'ok';
  db.prepare(
    `INSERT INTO raw_records (id, site_id, source, gateway_id, kind, payload, recorded_at, received_at,
       original_timestamp, replay_dataset_id, dedupe_key, quality, quality_note)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
  ).run(
    id,
    input.siteId,
    input.source,
    input.gatewayId ?? null,
    input.kind,
    JSON.stringify(input.payload),
    input.recordedAt,
    receivedAt,
    input.originalTimestamp ?? null,
    input.replayDatasetId ?? null,
    input.dedupeKey ?? null,
    quality,
  );

  // 4. Derived-table projection for accepted records.
  if (input.kind === 'production_batch') {
    projectBatch(db, id, input, now);
  } else if (input.kind === 'lab_filter_mass') {
    projectLabResult(db, id, input);
  }

  return { recordId: id, accepted: true, quality };
}

/** Create/update the derived batches row from an accepted production record. */
function projectBatch(db: DB, recordId: string, input: IngestInput, now: Date): void {
  const p = productionBatchSchema.parse(input.payload);
  const machine = db
    .prepare(`SELECT id FROM machines WHERE id = ? AND site_id = ?`)
    .get(p.machine_id, input.siteId);
  if (!machine) {
    // The raw record stays (append-only) but no batch is derived; note the problem.
    db.prepare(
      `INSERT INTO raw_records (id, site_id, source, kind, payload, recorded_at, received_at, quality, quality_note)
       VALUES (?, ?, 'import', 'projection_error', ?, ?, ?, 'invalid_rejected', ?)`,
    ).run(
      newId('raw'),
      input.siteId,
      JSON.stringify({ record_id: recordId }),
      input.recordedAt,
      now.toISOString(),
      `production_batch ${recordId} references unknown machine ${p.machine_id}; batch not scheduled.`,
    );
    return;
  }

  const existing = db
    .prepare(
      `SELECT b.id FROM batches b JOIN raw_records r ON r.id = b.source_record_id
       WHERE b.site_id = ? AND json_extract(r.payload, '$.external_ref') = ?`,
    )
    .get(input.siteId, p.external_ref) as { id: string } | undefined;

  if (existing) {
    db.prepare(
      `UPDATE batches SET machine_id = ?, customer_ref = ?, fabric_class = ?, mass_kg = ?, program = ?,
        is_first_wash = ?, planned_start = ?, earliest_start = ?, latest_start = ?, source_record_id = ?, updated_at = ?
       WHERE id = ?`,
    ).run(
      p.machine_id,
      p.customer_ref,
      p.fabric_class,
      p.mass_kg,
      p.program,
      p.is_first_wash ? 1 : 0,
      p.planned_start,
      p.earliest_start,
      p.latest_start,
      recordId,
      now.toISOString(),
      existing.id,
    );
  } else {
    db.prepare(
      `INSERT INTO batches (id, site_id, machine_id, customer_ref, fabric_class, mass_kg, program,
         is_first_wash, planned_start, earliest_start, latest_start, status, source_record_id, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?)`,
    ).run(
      newId('bat'),
      input.siteId,
      p.machine_id,
      p.customer_ref,
      p.fabric_class,
      p.mass_kg,
      p.program,
      p.is_first_wash ? 1 : 0,
      p.planned_start,
      p.earliest_start,
      p.latest_start,
      recordId,
      now.toISOString(),
    );
  }
}

function projectLabResult(db: DB, recordId: string, input: IngestInput): void {
  const p = labResultSchema.parse(input.payload);
  db.prepare(
    `INSERT INTO lab_results (id, site_id, raw_record_id, sample_point, sampled_at, analyte, value, unit, method, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
  ).run(newId('lab'), input.siteId, recordId, p.sample_point, p.sampled_at, p.analyte, p.value, p.unit, p.method);
}

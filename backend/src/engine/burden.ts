import type { DB } from '../db/db.js';
import { newId } from '../domain/ids.js';
import type { Batch, SourcedValue } from '../domain/types.js';

interface CoefficientRow {
  id: string;
  family: string;
  key: string;
  version: number;
  value: number;
  low: number;
  high: number;
  unit: string;
  evidence: string;
  citation: string;
}

/** Latest active version of a coefficient, or null if none exists. */
export function latestCoefficient(db: DB, family: string, key: string): CoefficientRow | null {
  const row = db
    .prepare(
      `SELECT * FROM coefficients WHERE family = ? AND key = ? AND superseded_by IS NULL
       ORDER BY version DESC LIMIT 1`,
    )
    .get(family, key) as CoefficientRow | undefined;
  return row ?? null;
}

export interface BurdenResult {
  sourced: SourcedValue;
  calculationId: string | null;
}

/**
 * Predicted microfibre release of a batch (mg), with propagated range.
 * Persists a full calculation record. If a required coefficient is missing,
 * returns an honest 'unavailable' value — never a substituted default.
 */
export function computeBatchBurden(db: DB, batch: Batch, now: Date = new Date()): BurdenResult {
  const shed = latestCoefficient(db, 'shedding_rate', batch.fabricClass);
  const mod = latestCoefficient(db, 'program_modifier', batch.program);
  const firstWash = batch.isFirstWash
    ? latestCoefficient(db, 'first_wash_multiplier', 'default')
    : null;

  const missing: string[] = [];
  if (!shed) missing.push(`shedding_rate.${batch.fabricClass}`);
  if (!mod) missing.push(`program_modifier.${batch.program}`);
  if (batch.isFirstWash && !firstWash) missing.push('first_wash_multiplier.default');

  const computedAt = now.toISOString();
  const calcId = newId('calc');

  if (missing.length > 0) {
    db.prepare(
      `INSERT INTO calculations
        (id, site_id, formula_id, subject_kind, subject_id, inputs, coefficient_ids,
         source_record_ids, assumptions, value, low, high, unit, evidence, quality,
         missing_reason, computed_at)
       VALUES (?, ?, 'batch_burden@1', 'batch_burden', ?, ?, ?, ?, ?, NULL, NULL, NULL,
               'mg', 'unavailable', 'partial', ?, ?)`,
    ).run(
      calcId,
      batch.siteId,
      batch.id,
      JSON.stringify({ mass_kg: batch.massKg, fabric_class: batch.fabricClass, program: batch.program }),
      JSON.stringify([]),
      JSON.stringify([batch.sourceRecordId]),
      JSON.stringify([]),
      `Missing coefficients: ${missing.join(', ')}`,
      computedAt,
    );
    return {
      calculationId: calcId,
      sourced: {
        value: null,
        unit: 'mg',
        evidence: 'unavailable',
        basis: null,
        range: null,
        calculationId: calcId,
        sourceRecordIds: [batch.sourceRecordId],
        asOf: computedAt,
        stale: false,
        missing: {
          reason: 'A required shedding coefficient is not defined for this batch.',
          requiredInputs: missing,
        },
      },
    };
  }

  const fw = batch.isFirstWash && firstWash ? firstWash : null;
  const value = batch.massKg * shed!.value * mod!.value * (fw ? fw.value : 1);
  const low = batch.massKg * shed!.low * mod!.low * (fw ? fw.low : 1);
  const high = batch.massKg * shed!.high * mod!.high * (fw ? fw.high : 1);

  const coefficientIds = [shed!.id, mod!.id, ...(fw ? [fw.id] : [])];
  const assumptions = [
    shed!.citation,
    mod!.citation,
    ...(fw ? [fw.citation] : []),
    'Batch mass and fabric classification taken from the imported production record.',
  ];

  db.prepare(
    `INSERT INTO calculations
      (id, site_id, formula_id, subject_kind, subject_id, inputs, coefficient_ids,
       source_record_ids, assumptions, value, low, high, unit, evidence, quality, computed_at)
     VALUES (?, ?, 'batch_burden@1', 'batch_burden', ?, ?, ?, ?, ?, ?, ?, ?, 'mg', 'estimated', 'ok', ?)`,
  ).run(
    calcId,
    batch.siteId,
    batch.id,
    JSON.stringify({
      mass_kg: batch.massKg,
      fabric_class: batch.fabricClass,
      program: batch.program,
      is_first_wash: batch.isFirstWash,
      shedding_rate: shed!.value,
      program_modifier: mod!.value,
      first_wash_multiplier: fw ? fw.value : 1,
    }),
    JSON.stringify(coefficientIds),
    JSON.stringify([batch.sourceRecordId]),
    JSON.stringify(assumptions),
    value,
    low,
    high,
    computedAt,
  );

  return {
    calculationId: calcId,
    sourced: {
      value,
      unit: 'mg',
      evidence: 'estimated',
      basis: 'calculation',
      range: { low, high },
      calculationId: calcId,
      sourceRecordIds: [batch.sourceRecordId],
      asOf: computedAt,
      stale: false,
    },
  };
}

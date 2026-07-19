import { describe, it, expect } from 'vitest';
import { testDb, SITE_ID, addBatch, addTankLevel } from './helpers.js';
import { computeBatchBurden } from '../src/engine/burden.js';
import { buildForecast } from '../src/engine/forecast.js';
import { loadBatch } from '../src/engine/forecast.js';

const NOW = new Date('2026-06-18T07:30:00.000Z');

function getBatch(db: ReturnType<typeof testDb>, recordId: string) {
  const row = db
    .prepare(`SELECT * FROM batches WHERE source_record_id = ?`)
    .get(recordId) as Record<string, unknown>;
  return loadBatch(row);
}

describe('batch burden calculation', () => {
  it('computes polyester burden from literature coefficients with range', () => {
    const db = testDb();
    const rec = addBatch(db, { fabric_class: 'polyester', mass_kg: 50, program: 'standard' });
    const batch = getBatch(db, rec);
    const { sourced } = computeBatchBurden(db, batch, NOW);
    // 50 kg × 216 mg/kg × 1.0 = 10,800 mg
    expect(sourced.value).toBeCloseTo(10_800, 5);
    expect(sourced.range?.low).toBeCloseTo(50 * 124, 5);
    expect(sourced.range?.high).toBeCloseTo(50 * 308, 5);
    expect(sourced.evidence).toBe('estimated');
    expect(sourced.sourceRecordIds).toContain(rec);
    expect(sourced.calculationId).toBeTruthy();
  });

  it('applies program modifier and first-wash multiplier', () => {
    const db = testDb();
    const rec = addBatch(db, {
      fabric_class: 'microfibre_synthetic',
      mass_kg: 30,
      program: 'heavy_soil',
      is_first_wash: true,
    });
    const { sourced } = computeBatchBurden(db, getBatch(db, rec), NOW);
    // 30 × 320 × 1.25 × 2.8
    expect(sourced.value).toBeCloseTo(30 * 320 * 1.25 * 2.8, 5);
  });

  it('persists the calculation with formula version, coefficients, and assumptions', () => {
    const db = testDb();
    const rec = addBatch(db, { fabric_class: 'poly_cotton', mass_kg: 40 });
    const { calculationId } = computeBatchBurden(db, getBatch(db, rec), NOW);
    const calc = db.prepare(`SELECT * FROM calculations WHERE id = ?`).get(calculationId) as Record<string, unknown>;
    expect(calc.formula_id).toBe('batch_burden@1');
    const coefficients = JSON.parse(calc.coefficient_ids as string) as string[];
    expect(coefficients).toContain('shed.poly_cotton@1');
    expect(coefficients).toContain('mod.standard@1');
    const assumptions = JSON.parse(calc.assumptions as string) as string[];
    expect(assumptions.some((a) => a.includes('Napper & Thompson'))).toBe(true);
    expect(JSON.parse(calc.source_record_ids as string)).toContain(rec);
  });

  it('returns an honest unavailable state when a coefficient is missing', () => {
    const db = testDb();
    const rec = addBatch(db, { fabric_class: 'cotton' });
    db.prepare(`DELETE FROM coefficients WHERE family = 'shedding_rate' AND key = 'cotton'`).run();
    const { sourced } = computeBatchBurden(db, getBatch(db, rec), NOW);
    expect(sourced.value).toBeNull();
    expect(sourced.evidence).toBe('unavailable');
    expect(sourced.missing?.requiredInputs).toContain('shedding_rate.cotton');
  });
});

describe('shift pulse forecast', () => {
  it('buckets drain events and simulates the holding tank', () => {
    const db = testDb();
    addTankLevel(db, 200, '2026-06-18T07:25:00.000Z');
    addBatch(db, { planned_start: '2026-06-18T08:00:00.000Z', mass_kg: 50 });
    const f = buildForecast(db, SITE_ID, { now: NOW });
    expect(f.buckets).toHaveLength(48);
    const totalWater = f.buckets.reduce((s, b) => s + b.inflowWaterL, 0);
    expect(totalWater).toBeCloseTo(50 * 11, 3); // full batch water lands in horizon
    expect(f.tankLevelNow.value).toBe(200);
    expect(f.tankLevelNow.evidence).toBe('measured');
    expect(f.tankLevelNow.stale).toBe(false);
  });

  it('flags a stale tank reading and still simulates honestly', () => {
    const db = testDb();
    addTankLevel(db, 500, '2026-06-18T05:00:00.000Z'); // 2.5 h old
    addBatch(db);
    const f = buildForecast(db, SITE_ID, { now: NOW });
    expect(f.tankLevelNow.stale).toBe(true);
    expect(f.quality.some((q) => q.includes('stale'))).toBe(true);
  });

  it('uses an explicit assumed baseline when no telemetry exists', () => {
    const db = testDb();
    addBatch(db);
    const f = buildForecast(db, SITE_ID, { now: NOW });
    expect(f.tankLevelNow.evidence).toBe('assumed');
    expect(f.tankLevelNow.missing?.requiredInputs).toContain('tank_level reading');
  });

  it('detects a peak with bypass when clustered inflow exceeds capacity', () => {
    const db = testDb();
    addTankLevel(db, 1500, '2026-06-18T07:28:00.000Z');
    // Four heavy batches draining together on different machines.
    addBatch(db, { machine_id: 'mach_we1', planned_start: '2026-06-18T08:00:00.000Z', mass_kg: 60 });
    addBatch(db, { machine_id: 'mach_we2', planned_start: '2026-06-18T08:00:00.000Z', mass_kg: 60 });
    addBatch(db, { machine_id: 'mach_we3', planned_start: '2026-06-18T08:05:00.000Z', mass_kg: 60 });
    addBatch(db, { machine_id: 'mach_tun1', planned_start: '2026-06-18T08:05:00.000Z', mass_kg: 120 });
    const f = buildForecast(db, SITE_ID, { now: NOW });
    expect(f.totals.bypassL).toBeGreaterThan(0);
    expect(f.peak).not.toBeNull();
    expect(f.peak!.driverBatchIds.length).toBeGreaterThan(0);
    const bypassBuckets = f.buckets.filter((b) => b.risk === 'bypass');
    expect(bypassBuckets.length).toBeGreaterThan(0);
  });

  it('excludes drains that already happened (reflected in the measured level)', () => {
    const db = testDb();
    addTankLevel(db, 900, '2026-06-18T07:29:00.000Z');
    // Batch started at 06:45; its first drain (~07:15) has passed by NOW 07:30.
    addBatch(db, { planned_start: '2026-06-18T06:45:00.000Z' });
    const f = buildForecast(db, SITE_ID, { now: NOW });
    const totalWater = f.buckets.reduce((s, b) => s + b.inflowWaterL, 0);
    expect(totalWater).toBeLessThan(50 * 11); // only the remaining drains count
    expect(totalWater).toBeGreaterThan(0);
  });

  it('persists a capacity_risk calculation with provenance', () => {
    const db = testDb();
    const rec = addBatch(db);
    const f = buildForecast(db, SITE_ID, { now: NOW });
    const calc = db.prepare(`SELECT * FROM calculations WHERE id = ?`).get(f.calculationId) as Record<string, unknown>;
    expect(calc.formula_id).toBe('capacity_risk@1');
    expect(JSON.parse(calc.source_record_ids as string)).toContain(rec);
  });
});

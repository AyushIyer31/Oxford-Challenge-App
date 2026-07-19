import type { DB } from '../db/db.js';
import { newId } from '../domain/ids.js';
import type { Batch, SourcedValue } from '../domain/types.js';
import { computeBatchBurden } from './burden.js';
import { PROGRAM_PROFILES } from './knowledge.js';

export const BUCKET_MIN = 15;
export const HORIZON_HOURS = 12;
/** A tank reading older than this is flagged stale. */
export const TANK_FRESHNESS_MIN = 30;

export type BucketRisk = 'ok' | 'elevated' | 'critical' | 'bypass';

export interface ForecastBucket {
  start: string;
  end: string;
  inflowWaterL: number;
  inflowFibreMg: number;
  inflowFibreLow: number;
  inflowFibreHigh: number;
  projectedTankL: number;
  headroomPct: number;
  treatedL: number;
  bypassL: number;
  bypassFibreMg: number;
  risk: BucketRisk;
  contributingBatchIds: string[];
}

export interface PeakWindow {
  windowStart: string;
  windowEnd: string;
  maxProjectedTankL: number;
  bypassL: number;
  bypassFibreMg: number;
  driverBatchIds: string[];
}

export interface ShiftPulseForecast {
  siteId: string;
  generatedAt: string;
  horizonStart: string;
  horizonEnd: string;
  buckets: ForecastBucket[];
  tankLevelNow: SourcedValue;
  tankCapacityL: number;
  treatmentThroughputLMin: SourcedValue;
  peak: PeakWindow | null;
  totals: {
    predictedFibreMg: SourcedValue;
    inflowWaterL: number;
    bypassL: number;
    bypassFibreMg: number;
  };
  calculationId: string;
  quality: string[];
  batchBurdens: Record<string, SourcedValue>;
}

interface SiteRow {
  id: string;
  treatment_throughput_l_min: number;
  treatment_capture_efficiency: number;
  capture_efficiency_evidence: string;
  holding_tank_capacity_l: number;
  holding_tank_low_l: number;
}

interface MachineRow {
  id: string;
  water_l_per_kg: number;
}

export function loadBatch(row: Record<string, unknown>): Batch {
  return {
    id: row.id as string,
    siteId: row.site_id as string,
    machineId: row.machine_id as string,
    customerRef: row.customer_ref as string,
    fabricClass: row.fabric_class as Batch['fabricClass'],
    massKg: row.mass_kg as number,
    program: row.program as Batch['program'],
    isFirstWash: Boolean(row.is_first_wash),
    plannedStart: row.planned_start as string,
    earliestStart: row.earliest_start as string,
    latestStart: row.latest_start as string,
    status: row.status as Batch['status'],
    sourceRecordId: row.source_record_id as string,
  };
}

/** Latest cached burden calc for a batch, or a fresh one if stale/absent. */
function batchBurden(db: DB, batch: Batch, now: Date): SourcedValue {
  const cached = db
    .prepare(
      `SELECT c.* FROM calculations c
       JOIN batches b ON b.id = c.subject_id
       WHERE c.subject_kind = 'batch_burden' AND c.subject_id = ? AND c.computed_at >= b.updated_at
       ORDER BY c.computed_at DESC LIMIT 1`,
    )
    .get(batch.id) as Record<string, unknown> | undefined;
  if (cached) {
    return {
      value: cached.value as number | null,
      unit: cached.unit as string,
      evidence: cached.evidence as SourcedValue['evidence'],
      basis: cached.evidence === 'unavailable' ? null : 'calculation',
      range:
        cached.low != null && cached.high != null
          ? { low: cached.low as number, high: cached.high as number }
          : null,
      calculationId: cached.id as string,
      sourceRecordIds: JSON.parse(cached.source_record_ids as string),
      asOf: cached.computed_at as string,
      stale: false,
      ...(cached.evidence === 'unavailable'
        ? {
            missing: {
              reason: (cached.missing_reason as string) ?? 'Inputs missing.',
              requiredInputs: [],
            },
          }
        : {}),
    };
  }
  return computeBatchBurden(db, batch, now).sourced;
}

/** Most recent tank level reading, honestly sourced (stale/absent handled explicitly). */
function currentTankLevel(db: DB, siteId: string, site: SiteRow, now: Date): SourcedValue {
  const reading = db
    .prepare(
      `SELECT * FROM raw_records
       WHERE site_id = ? AND kind = 'tank_level' AND quality IN ('ok','stale')
       ORDER BY recorded_at DESC LIMIT 1`,
    )
    .get(siteId) as Record<string, unknown> | undefined;

  if (!reading) {
    return {
      value: site.holding_tank_low_l,
      unit: 'L',
      evidence: 'assumed',
      basis: 'manual',
      range: { low: 0, high: site.holding_tank_capacity_l * 0.2 },
      calculationId: null,
      sourceRecordIds: [],
      asOf: null,
      stale: false,
      missing: {
        reason:
          'No tank level telemetry has been received. Simulation starts from the configured post-drain baseline.',
        requiredInputs: ['tank_level reading'],
      },
    };
  }

  const payload = JSON.parse(reading.payload as string) as { level_l: number };
  const recordedAt = new Date(reading.recorded_at as string);
  const ageMin = (now.getTime() - recordedAt.getTime()) / 60_000;
  const stale = ageMin > TANK_FRESHNESS_MIN;
  const isReplay = reading.source === 'replay';

  return {
    value: payload.level_l,
    unit: 'L',
    evidence: 'measured',
    basis: isReplay ? 'replay' : 'sensor',
    range: null,
    calculationId: null,
    sourceRecordIds: [reading.id as string],
    asOf: reading.recorded_at as string,
    stale,
  };
}

function riskFor(headroomPct: number, bypassL: number): BucketRisk {
  if (bypassL > 0) return 'bypass';
  if (headroomPct < 10) return 'critical';
  if (headroomPct < 25) return 'elevated';
  return 'ok';
}

export interface ForecastOptions {
  now?: Date;
  /** override the schedule (used by the optimizer to evaluate candidate moves) */
  batchOverrides?: Map<string, string>; // batchId -> plannedStart ISO
  /** skip persisting the calculation (optimizer inner loop) */
  dryRun?: boolean;
  /** shared burden cache so optimizer candidate evaluations skip DB lookups */
  burdenCache?: Map<string, SourcedValue>;
}

/**
 * Build the Shift Pulse forecast: bucketed inflow from scheduled batches,
 * holding-tank simulation against SymbioMembrane throughput, risk
 * classification, and peak detection. Persists a capacity_risk calculation
 * with full provenance unless dryRun.
 */
export function buildForecast(db: DB, siteId: string, opts: ForecastOptions = {}): ShiftPulseForecast {
  const now = opts.now ?? new Date();
  const site = db.prepare(`SELECT * FROM sites WHERE id = ?`).get(siteId) as SiteRow | undefined;
  if (!site) throw Object.assign(new Error(`Unknown site ${siteId}`), { statusCode: 404 });

  const machines = new Map<string, MachineRow>();
  for (const m of db.prepare(`SELECT id, water_l_per_kg FROM machines WHERE site_id = ?`).all(siteId) as MachineRow[]) {
    machines.set(m.id, m);
  }

  const horizonStart = new Date(Math.floor(now.getTime() / (BUCKET_MIN * 60_000)) * BUCKET_MIN * 60_000);
  const bucketCount = (HORIZON_HOURS * 60) / BUCKET_MIN;
  const horizonEnd = new Date(horizonStart.getTime() + bucketCount * BUCKET_MIN * 60_000);

  const batchRows = db
    .prepare(
      `SELECT * FROM batches
       WHERE site_id = ? AND status IN ('scheduled','running','draining')
       ORDER BY planned_start`,
    )
    .all(siteId) as Record<string, unknown>[];
  const batches = batchRows.map(loadBatch);

  const quality: string[] = [];
  const buckets: ForecastBucket[] = [];
  for (let i = 0; i < bucketCount; i++) {
    const start = new Date(horizonStart.getTime() + i * BUCKET_MIN * 60_000);
    buckets.push({
      start: start.toISOString(),
      end: new Date(start.getTime() + BUCKET_MIN * 60_000).toISOString(),
      inflowWaterL: 0,
      inflowFibreMg: 0,
      inflowFibreLow: 0,
      inflowFibreHigh: 0,
      projectedTankL: 0,
      headroomPct: 100,
      treatedL: 0,
      bypassL: 0,
      bypassFibreMg: 0,
      risk: 'ok',
      contributingBatchIds: [],
    });
  }

  const burdens: Record<string, SourcedValue> = {};
  const sourceRecordIds = new Set<string>();
  const coefficientIds = new Set<string>();
  let totalFibre = 0;
  let totalFibreLow = 0;
  let totalFibreHigh = 0;
  let totalWater = 0;
  let unavailableBatches = 0;

  for (const batch of batches) {
    const profile = PROGRAM_PROFILES[batch.program];
    const machine = machines.get(batch.machineId);
    if (!profile || !machine) {
      quality.push(`Batch ${batch.id}: ${!profile ? 'unknown wash program' : 'unknown machine'} — excluded from forecast.`);
      continue;
    }
    let burden = opts.burdenCache?.get(batch.id);
    if (!burden) {
      burden = batchBurden(db, batch, now);
      opts.burdenCache?.set(batch.id, burden);
    }
    burdens[batch.id] = burden;
    burden.sourceRecordIds.forEach((r) => sourceRecordIds.add(r));
    if (burden.evidence === 'unavailable' || burden.value == null) {
      unavailableBatches += 1;
      quality.push(
        `Batch ${batch.id} (${batch.customerRef}): fibre burden unavailable — batch contributes water volume only.`,
      );
    }

    const startIso = opts.batchOverrides?.get(batch.id) ?? batch.plannedStart;
    const start = new Date(startIso);
    const waterTotal = batch.massKg * machine.water_l_per_kg;

    for (const drain of profile.drains) {
      const drainAt = new Date(start.getTime() + profile.durationMin * drain.atFraction * 60_000);
      // Drains already discharged are reflected in the measured tank level;
      // counting them again would double-book the inflow.
      if (drainAt < now || drainAt >= horizonEnd) continue;
      const idx = Math.floor((drainAt.getTime() - horizonStart.getTime()) / (BUCKET_MIN * 60_000));
      const bucket = buckets[idx];
      if (!bucket) continue;
      bucket.inflowWaterL += waterTotal * drain.waterShare;
      if (burden.value != null) {
        bucket.inflowFibreMg += burden.value * drain.fibreShare;
        bucket.inflowFibreLow += (burden.range?.low ?? burden.value) * drain.fibreShare;
        bucket.inflowFibreHigh += (burden.range?.high ?? burden.value) * drain.fibreShare;
      }
      if (!bucket.contributingBatchIds.includes(batch.id)) bucket.contributingBatchIds.push(batch.id);
    }
    totalWater += waterTotal;
    if (burden.value != null) {
      totalFibre += burden.value;
      totalFibreLow += burden.range?.low ?? burden.value;
      totalFibreHigh += burden.range?.high ?? burden.value;
    }
  }

  // --- tank simulation -------------------------------------------------------
  const tankNow = currentTankLevel(db, siteId, site, now);
  if (tankNow.stale) {
    quality.push(`Tank level reading is stale (last received ${tankNow.asOf}). Simulation starts from the stale value.`);
  }
  if (tankNow.evidence === 'assumed') {
    quality.push('No tank telemetry available — simulation starts from configured post-drain baseline.');
  }
  tankNow.sourceRecordIds.forEach((r) => sourceRecordIds.add(r));

  const throughput = site.treatment_throughput_l_min;
  let level = tankNow.value ?? site.holding_tank_low_l;
  let totalBypassL = 0;
  let totalBypassFibre = 0;

  for (const bucket of buckets) {
    const treatable = throughput * BUCKET_MIN;
    const demand = level + bucket.inflowWaterL;
    const treated = Math.min(treatable, demand);
    let next = demand - treated;
    let bypass = 0;
    if (next > site.holding_tank_capacity_l) {
      bypass = next - site.holding_tank_capacity_l;
      next = site.holding_tank_capacity_l;
    }
    const concentration = bucket.inflowWaterL > 0 ? bucket.inflowFibreMg / bucket.inflowWaterL : 0;
    bucket.treatedL = treated;
    bucket.bypassL = bypass;
    bucket.bypassFibreMg = bypass * concentration;
    bucket.projectedTankL = next;
    bucket.headroomPct = Math.max(0, ((site.holding_tank_capacity_l - next) / site.holding_tank_capacity_l) * 100);
    bucket.risk = riskFor(bucket.headroomPct, bypass);
    totalBypassL += bypass;
    totalBypassFibre += bucket.bypassFibreMg;
    level = next;
  }

  // --- peak detection --------------------------------------------------------
  let peak: PeakWindow | null = null;
  let windowStartIdx = -1;
  let best: { start: number; end: number; maxLevel: number; bypassL: number; bypassFibre: number } | null = null;
  for (let i = 0; i <= buckets.length; i++) {
    const risky = i < buckets.length && buckets[i]!.risk !== 'ok';
    if (risky && windowStartIdx === -1) windowStartIdx = i;
    if (!risky && windowStartIdx !== -1) {
      const slice = buckets.slice(windowStartIdx, i);
      const cand = {
        start: windowStartIdx,
        end: i - 1,
        maxLevel: Math.max(...slice.map((b) => b.projectedTankL)),
        bypassL: slice.reduce((s, b) => s + b.bypassL, 0),
        bypassFibre: slice.reduce((s, b) => s + b.bypassFibreMg, 0),
      };
      if (!best || cand.bypassL > best.bypassL || (cand.bypassL === best.bypassL && cand.maxLevel > best.maxLevel)) {
        best = cand;
      }
      windowStartIdx = -1;
    }
  }
  if (best) {
    const slice = buckets.slice(best.start, best.end + 1);
    const drivers = new Map<string, number>();
    for (const b of slice) {
      for (const id of b.contributingBatchIds) {
        drivers.set(id, (drivers.get(id) ?? 0) + b.inflowFibreMg);
      }
    }
    peak = {
      windowStart: buckets[best.start]!.start,
      windowEnd: buckets[best.end]!.end,
      maxProjectedTankL: best.maxLevel,
      bypassL: best.bypassL,
      bypassFibreMg: best.bypassFibre,
      driverBatchIds: [...drivers.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id),
    };
  }

  // --- persist the capacity_risk calculation ---------------------------------
  const calcId = newId('calc');
  const generatedAt = now.toISOString();
  if (!opts.dryRun) {
    for (const b of Object.values(burdens)) {
      if (b.calculationId) coefficientIds.add(b.calculationId);
    }
    db.prepare(
      `INSERT INTO calculations
        (id, site_id, formula_id, subject_kind, subject_id, inputs, coefficient_ids,
         source_record_ids, assumptions, value, low, high, unit, evidence, quality, computed_at)
       VALUES (?, ?, 'capacity_risk@1', 'capacity_risk', ?, ?, ?, ?, ?, ?, NULL, NULL, 'L', 'estimated', ?, ?)`,
    ).run(
      calcId,
      siteId,
      `${siteId}:${generatedAt}`,
      JSON.stringify({
        batch_count: batches.length,
        horizon_start: horizonStart.toISOString(),
        horizon_end: horizonEnd.toISOString(),
        tank_level_start_l: tankNow.value,
        tank_capacity_l: site.holding_tank_capacity_l,
        throughput_l_min: throughput,
        burden_calculation_ids: Object.values(burdens).map((b) => b.calculationId),
      }),
      JSON.stringify([...coefficientIds]),
      JSON.stringify([...sourceRecordIds]),
      JSON.stringify([
        ...Object.values(PROGRAM_PROFILES).map((p) => p.assumption),
        'Bypassed water is assumed to carry the bucket-average fibre concentration.',
        'Treatment throughput uses the SymbioMembrane skid rated capacity.',
      ]),
      totalBypassL,
      unavailableBatches > 0 ? 'partial' : 'ok',
      generatedAt,
    );
  }

  return {
    siteId,
    generatedAt,
    horizonStart: horizonStart.toISOString(),
    horizonEnd: horizonEnd.toISOString(),
    buckets,
    tankLevelNow: tankNow,
    tankCapacityL: site.holding_tank_capacity_l,
    treatmentThroughputLMin: {
      value: throughput,
      unit: 'L/min',
      evidence: 'assumed',
      basis: 'manual',
      range: null,
      calculationId: null,
      sourceRecordIds: [],
      asOf: generatedAt,
      stale: false,
    },
    peak,
    totals: {
      predictedFibreMg: {
        value: totalFibre,
        unit: 'mg',
        evidence: 'estimated',
        basis: 'calculation',
        range: { low: totalFibreLow, high: totalFibreHigh },
        calculationId: calcId,
        sourceRecordIds: [...sourceRecordIds],
        asOf: generatedAt,
        stale: false,
      },
      inflowWaterL: totalWater,
      bypassL: totalBypassL,
      bypassFibreMg: totalBypassFibre,
    },
    calculationId: calcId,
    quality,
    batchBurdens: burdens,
  };
}

import type { DB } from './db/db.js';
import type { Batch, SourcedValue } from './domain/types.js';
import { PROGRAM_PROFILES } from './engine/knowledge.js';
import type { RecommendationRow } from './engine/recommend.js';

export interface ApiDrainEvent {
  at: string;
  waterL: number;
  fibreShare: number;
}

export interface ApiBatch {
  id: string;
  customerRef: string;
  machineId: string;
  machineName: string;
  fabricClass: string;
  massKg: number;
  program: string;
  programDurationMin: number;
  isFirstWash: boolean;
  plannedStart: string;
  earliestStart: string;
  latestStart: string;
  status: string;
  burden: SourcedValue | null;
  drainEvents: ApiDrainEvent[];
  sourceRecordId: string;
  replay: boolean;
  originalPlannedStart: string | null;
}

export function serializeBatch(db: DB, batch: Batch, burden: SourcedValue | null): ApiBatch {
  const machine = db.prepare(`SELECT name, water_l_per_kg FROM machines WHERE id = ?`).get(batch.machineId) as
    | { name: string; water_l_per_kg: number }
    | undefined;
  const profile = PROGRAM_PROFILES[batch.program];
  const source = db
    .prepare(`SELECT source, payload FROM raw_records WHERE id = ?`)
    .get(batch.sourceRecordId) as { source: string; payload: string } | undefined;
  const isReplay = source?.source === 'replay';
  // "Original start" means the pre-intervention slot: the fromStart of the
  // first applied schedule change that moved this batch. (The dataset's
  // original timestamp is separate and lives on the raw source record.)
  let originalPlannedStart: string | null = null;
  const changes = db
    .prepare(
      `SELECT payload FROM raw_records WHERE site_id = ? AND kind = 'schedule_change' ORDER BY received_at ASC`,
    )
    .all(batch.siteId) as { payload: string }[];
  for (const change of changes) {
    try {
      const moves = (JSON.parse(change.payload).moves ?? []) as { batchId: string; fromStart: string }[];
      const move = moves.find((m) => m.batchId === batch.id);
      if (move) {
        originalPlannedStart = move.fromStart;
        break;
      }
    } catch {
      // malformed change payloads are ignored for display purposes
    }
  }
  const start = new Date(batch.plannedStart).getTime();
  const water = batch.massKg * (machine?.water_l_per_kg ?? 0);
  return {
    id: batch.id,
    customerRef: batch.customerRef,
    machineId: batch.machineId,
    machineName: machine?.name ?? batch.machineId,
    fabricClass: batch.fabricClass,
    massKg: batch.massKg,
    program: batch.program,
    programDurationMin: profile?.durationMin ?? 60,
    isFirstWash: batch.isFirstWash,
    plannedStart: batch.plannedStart,
    earliestStart: batch.earliestStart,
    latestStart: batch.latestStart,
    status: batch.status,
    burden,
    drainEvents: (profile?.drains ?? []).map((d) => ({
      at: new Date(start + (profile?.durationMin ?? 60) * d.atFraction * 60_000).toISOString(),
      waterL: water * d.waterShare,
      fibreShare: d.fibreShare,
    })),
    sourceRecordId: batch.sourceRecordId,
    replay: isReplay,
    originalPlannedStart,
  };
}

export interface ApiRecommendation {
  id: string;
  createdAt: string;
  status: string;
  title: string;
  peakWindowStart: string;
  peakWindowEnd: string;
  driverBatchIds: string[];
  riskCalculationId: string;
  proposedMoves: { batchId: string; fromStart: string; toStart: string; machineId: string; reasonCode: string }[];
  rationale: string;
  expectedPeakReductionPct: number | null;
  optimizerRunId: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
}

export function serializeRecommendation(row: RecommendationRow): ApiRecommendation {
  return {
    id: row.id,
    createdAt: row.created_at,
    status: row.status,
    title: row.title,
    peakWindowStart: row.peak_window_start,
    peakWindowEnd: row.peak_window_end,
    driverBatchIds: JSON.parse(row.driver_batch_ids),
    riskCalculationId: row.risk_calculation_id,
    proposedMoves: JSON.parse(row.proposed_moves),
    rationale: row.rationale,
    expectedPeakReductionPct: row.expected_peak_reduction_pct,
    optimizerRunId: row.optimizer_run_id,
    decidedBy: row.decided_by,
    decidedAt: row.decided_at,
  };
}

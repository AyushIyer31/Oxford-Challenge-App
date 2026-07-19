import type { DB } from '../db/db.js';
import { newId } from '../domain/ids.js';
import type { Batch, ScheduleMove } from '../domain/types.js';
import { buildForecast, loadBatch, BUCKET_MIN } from './forecast.js';
import { PROGRAM_PROFILES } from './knowledge.js';

/** Minutes a machine needs between batches (unload / reload). */
const TURNAROUND_MIN = 10;
/** Candidate start-time step. */
const STEP_MIN = 15;
/** Local-search improvement passes. */
const MAX_PASSES = 3;

export interface OptimizerConstraints {
  movableStatuses: string[];
  turnaroundMin: number;
  stepMin: number;
  respectEarliestLatest: boolean;
  machineNoOverlap: boolean;
}

export interface OptimizerResult {
  runId: string | null;
  status: 'optimal' | 'improved' | 'infeasible' | 'failed';
  objectiveBefore: number; // projected bypass litres
  objectiveAfter: number;
  moves: ScheduleMove[];
  infeasibleReasons: string[];
  durationMs: number;
  constraints: OptimizerConstraints;
}

function programDuration(batch: Batch): number {
  return PROGRAM_PROFILES[batch.program]?.durationMin ?? 60;
}

function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/**
 * All machine no-overlap violations for a candidate schedule, as sorted pair
 * keys. A trial is legal when its conflict set is a subset of the baseline's:
 * pre-existing conflicts in imported data must not veto unrelated moves, but
 * the optimizer never *introduces* a new conflict.
 */
function machineConflicts(batches: Batch[], starts: Map<string, string>, turnaroundMin: number): Set<string> {
  const conflicts = new Set<string>();
  const byMachine = new Map<string, Batch[]>();
  for (const b of batches) {
    const list = byMachine.get(b.machineId) ?? [];
    list.push(b);
    byMachine.set(b.machineId, list);
  }
  for (const list of byMachine.values()) {
    const spans = list
      .map((b) => {
        const start = new Date(starts.get(b.id) ?? b.plannedStart).getTime();
        return { id: b.id, start, end: start + (programDuration(b) + turnaroundMin) * 60_000 };
      })
      .sort((x, y) => x.start - y.start);
    for (let i = 1; i < spans.length; i++) {
      const prev = spans[i - 1]!;
      const cur = spans[i]!;
      if (overlaps(prev.start, prev.end, cur.start, cur.end)) {
        conflicts.add([prev.id, cur.id].sort().join('|'));
      }
    }
  }
  return conflicts;
}

function introducesConflict(trial: Set<string>, baseline: Set<string>): boolean {
  for (const pair of trial) if (!baseline.has(pair)) return true;
  return false;
}

function bypassOf(
  db: DB,
  siteId: string,
  starts: Map<string, string>,
  now: Date,
  burdenCache: Map<string, import('../domain/types.js').SourcedValue>,
): number {
  const f = buildForecast(db, siteId, { now, batchOverrides: starts, dryRun: true, burdenCache });
  return f.totals.bypassL;
}

/**
 * Deterministic local-search rescheduler.
 *
 * Objective: minimise projected untreated bypass litres over the forecast
 * horizon, moving only 'scheduled' batches, within each batch's
 * [earliest_start, latest_start] window, with machine no-overlap.
 *
 * Honest outcomes:
 *  - 'optimal'    bypass eliminated
 *  - 'improved'   bypass reduced but not eliminated
 *  - 'infeasible' no legal move reduces bypass; reasons explain which
 *                 constraints pin the driver batches
 */
export function runOptimizer(
  db: DB,
  siteId: string,
  requestedBy: string,
  opts: { now?: Date; recommendationId?: string | null; persist?: boolean } = {},
): OptimizerResult {
  const now = opts.now ?? new Date();
  const startedAt = new Date();
  const constraints: OptimizerConstraints = {
    movableStatuses: ['scheduled'],
    turnaroundMin: TURNAROUND_MIN,
    stepMin: STEP_MIN,
    respectEarliestLatest: true,
    machineNoOverlap: true,
  };

  try {
    const batchRows = db
      .prepare(
        `SELECT * FROM batches WHERE site_id = ? AND status IN ('scheduled','running','draining') ORDER BY planned_start`,
      )
      .all(siteId) as Record<string, unknown>[];
    const batches = batchRows.map(loadBatch);
    const movable = batches.filter((b) => constraints.movableStatuses.includes(b.status));

    const burdenCache = new Map<string, import('../domain/types.js').SourcedValue>();
    const baseline = buildForecast(db, siteId, { now, dryRun: true, burdenCache });
    const objectiveBefore = baseline.totals.bypassL;

    const starts = new Map<string, string>(batches.map((b) => [b.id, b.plannedStart]));
    let currentBypass = objectiveBefore;
    const infeasibleReasons: string[] = [];

    if (objectiveBefore <= 0) {
      return finish('optimal', [], 'No projected bypass — the current schedule is already feasible.');
    }
    if (movable.length === 0) {
      infeasibleReasons.push('No batches are in a movable state (only scheduled batches may be moved).');
      return finish('infeasible', []);
    }

    const baselineConflicts = machineConflicts(batches, starts, constraints.turnaroundMin);

    // Prioritise batches that drive the peak.
    const driverOrder = new Set(baseline.peak?.driverBatchIds ?? []);
    const ordered = [
      ...movable.filter((b) => driverOrder.has(b.id)),
      ...movable.filter((b) => !driverOrder.has(b.id)),
    ];

    for (let pass = 0; pass < MAX_PASSES && currentBypass > 0; pass++) {
      let improvedThisPass = false;
      for (const batch of ordered) {
        const earliest = new Date(batch.earliestStart).getTime();
        const latest = new Date(batch.latestStart).getTime();
        // A batch can never be moved into the past.
        const floor = Math.max(earliest, now.getTime());
        if (floor > latest) {
          if (pass === 0) {
            infeasibleReasons.push(
              `${batch.customerRef}: start window has already closed (latest allowed start ${batch.latestStart}).`,
            );
          }
          continue;
        }
        let bestStart = starts.get(batch.id)!;
        let bestBypass = currentBypass;
        for (let t = floor; t <= latest; t += constraints.stepMin * 60_000) {
          const candidate = new Date(t).toISOString();
          if (candidate === starts.get(batch.id)) continue;
          const trial = new Map(starts);
          trial.set(batch.id, candidate);
          if (introducesConflict(machineConflicts(batches, trial, constraints.turnaroundMin), baselineConflicts)) {
            continue;
          }
          const bypass = bypassOf(db, siteId, trial, now, burdenCache);
          if (bypass < bestBypass - 1e-6) {
            bestBypass = bypass;
            bestStart = candidate;
          }
        }
        if (bestStart !== starts.get(batch.id)) {
          starts.set(batch.id, bestStart);
          currentBypass = bestBypass;
          improvedThisPass = true;
        }
      }
      if (!improvedThisPass) break;
    }

    const moves: ScheduleMove[] = [];
    for (const batch of movable) {
      const to = starts.get(batch.id)!;
      if (to !== batch.plannedStart) {
        moves.push({
          batchId: batch.id,
          fromStart: batch.plannedStart,
          toStart: to,
          machineId: batch.machineId,
          reasonCode: 'flatten_peak',
        });
      }
    }

    if (moves.length === 0) {
      // Explain WHY nothing could move.
      for (const b of movable.filter((m) => driverOrder.has(m.id))) {
        const windowMin = (new Date(b.latestStart).getTime() - new Date(b.earliestStart).getTime()) / 60_000;
        if (windowMin < constraints.stepMin) {
          infeasibleReasons.push(
            `${b.customerRef}: pinned by its delivery deadline — start window is only ${Math.round(windowMin)} min wide.`,
          );
        }
      }
      if (infeasibleReasons.length === 0) {
        infeasibleReasons.push(
          'No combination of allowed batch moves reduces the projected bypass within delivery windows and machine availability.',
        );
      }
      return finish('infeasible', []);
    }

    const status = currentBypass <= 1e-6 ? 'optimal' : 'improved';
    return finish(status, moves);

    function finish(
      status: OptimizerResult['status'],
      moves: ScheduleMove[],
      note?: string,
    ): OptimizerResult {
      const finishedAt = new Date();
      const durationMs = finishedAt.getTime() - startedAt.getTime();
      if (note) infeasibleReasons.push(note);
      let runId: string | null = null;
      if (opts.persist !== false) {
        runId = newId('opt');
        db.prepare(
          `INSERT INTO optimizer_runs
            (id, site_id, recommendation_id, requested_by, started_at, finished_at, duration_ms,
             status, objective_before, objective_after, constraints, moves, infeasible_reasons,
             input_batch_snapshot)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          runId,
          siteId,
          opts.recommendationId ?? null,
          requestedBy,
          startedAt.toISOString(),
          finishedAt.toISOString(),
          durationMs,
          status,
          objectiveBefore,
          status === 'infeasible' ? objectiveBefore : currentBypass,
          JSON.stringify(constraints),
          JSON.stringify(moves),
          infeasibleReasons.length ? JSON.stringify(infeasibleReasons) : null,
          JSON.stringify(batches.map((b) => ({ id: b.id, plannedStart: b.plannedStart, status: b.status }))),
        );
      }
      return {
        runId,
        status,
        objectiveBefore,
        objectiveAfter: status === 'infeasible' ? objectiveBefore : currentBypass,
        moves,
        infeasibleReasons,
        durationMs,
        constraints,
      };
    }
  } catch (err) {
    const finishedAt = new Date();
    const durationMs = finishedAt.getTime() - startedAt.getTime();
    const runId = newId('opt');
    if (opts.persist !== false) {
      db.prepare(
        `INSERT INTO optimizer_runs
          (id, site_id, recommendation_id, requested_by, started_at, finished_at, duration_ms,
           status, objective_before, objective_after, constraints, moves, infeasible_reasons, input_batch_snapshot)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'failed', NULL, NULL, '{}', '[]', ?, '[]')`,
      ).run(
        runId,
        siteId,
        opts.recommendationId ?? null,
        requestedBy,
        startedAt.toISOString(),
        finishedAt.toISOString(),
        durationMs,
        JSON.stringify([(err as Error).message]),
      );
    }
    return {
      runId,
      status: 'failed',
      objectiveBefore: 0,
      objectiveAfter: 0,
      moves: [],
      infeasibleReasons: [(err as Error).message],
      durationMs,
      constraints: {
        movableStatuses: ['scheduled'],
        turnaroundMin: TURNAROUND_MIN,
        stepMin: STEP_MIN,
        respectEarliestLatest: true,
        machineNoOverlap: true,
      },
    };
  }
}

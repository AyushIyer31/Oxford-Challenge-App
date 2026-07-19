import { describe, it, expect } from 'vitest';
import { testDb, SITE_ID, addBatch, addTankLevel } from './helpers.js';
import { buildForecast } from '../src/engine/forecast.js';
import { runOptimizer } from '../src/engine/optimizer.js';
import { refreshRecommendation } from '../src/engine/recommend.js';

const NOW = new Date('2026-06-18T07:30:00.000Z');

/** A schedule that overruns capacity but has afternoon slack. */
function overloadedSite(windowHours = 6) {
  const db = testDb();
  addTankLevel(db, 1500, '2026-06-18T07:28:00.000Z');
  const latest = new Date(new Date('2026-06-18T08:00:00.000Z').getTime() + windowHours * 3600_000).toISOString();
  addBatch(db, { machine_id: 'mach_we1', planned_start: '2026-06-18T08:00:00.000Z', mass_kg: 60, latest_start: latest });
  addBatch(db, { machine_id: 'mach_we2', planned_start: '2026-06-18T08:00:00.000Z', mass_kg: 60, latest_start: latest });
  addBatch(db, { machine_id: 'mach_we3', planned_start: '2026-06-18T08:05:00.000Z', mass_kg: 60, latest_start: latest });
  addBatch(db, { machine_id: 'mach_tun1', planned_start: '2026-06-18T08:05:00.000Z', mass_kg: 120, latest_start: latest });
  return db;
}

describe('scheduling optimizer', () => {
  it('reduces projected bypass by moving batches within their windows', () => {
    const db = overloadedSite();
    const before = buildForecast(db, SITE_ID, { now: NOW, dryRun: true });
    expect(before.totals.bypassL).toBeGreaterThan(0);

    const result = runOptimizer(db, SITE_ID, 'usr_manager', { now: NOW });
    expect(['optimal', 'improved']).toContain(result.status);
    expect(result.objectiveAfter).toBeLessThan(result.objectiveBefore);
    expect(result.moves.length).toBeGreaterThan(0);
    // Moves respect each batch's window.
    for (const move of result.moves) {
      const batch = db.prepare(`SELECT * FROM batches WHERE id = ?`).get(move.batchId) as Record<string, unknown>;
      expect(new Date(move.toStart).getTime()).toBeGreaterThanOrEqual(new Date(batch.earliest_start as string).getTime());
      expect(new Date(move.toStart).getTime()).toBeLessThanOrEqual(new Date(batch.latest_start as string).getTime());
    }
    expect(result.runId).toBeTruthy();
    const run = db.prepare(`SELECT * FROM optimizer_runs WHERE id = ?`).get(result.runId) as Record<string, unknown>;
    expect(run.status).toBe(result.status);
    expect(run.duration_ms).toBeGreaterThanOrEqual(0);
  });

  it('returns an honest infeasible state when every batch is pinned', () => {
    const db = testDb();
    addTankLevel(db, 1500, '2026-06-18T07:28:00.000Z');
    // Pinned: latest_start === planned_start (no room to move).
    for (const machine of ['mach_we1', 'mach_we2', 'mach_we3', 'mach_tun1']) {
      addBatch(db, {
        machine_id: machine,
        planned_start: '2026-06-18T08:00:00.000Z',
        earliest_start: '2026-06-18T08:00:00.000Z',
        latest_start: '2026-06-18T08:00:00.000Z',
        mass_kg: machine === 'mach_tun1' ? 120 : 60,
      });
    }
    const result = runOptimizer(db, SITE_ID, 'usr_manager', { now: NOW });
    expect(result.status).toBe('infeasible');
    expect(result.moves).toHaveLength(0);
    expect(result.infeasibleReasons.length).toBeGreaterThan(0);
  });

  it('reports optimal with no moves when there is no bypass', () => {
    const db = testDb();
    addTankLevel(db, 100, '2026-06-18T07:28:00.000Z');
    addBatch(db, { planned_start: '2026-06-18T09:00:00.000Z' });
    const result = runOptimizer(db, SITE_ID, 'usr_manager', { now: NOW });
    expect(result.status).toBe('optimal');
    expect(result.moves).toHaveLength(0);
  });

  it('never schedules two batches on one machine to overlap', () => {
    const db = testDb();
    addTankLevel(db, 1600, '2026-06-18T07:28:00.000Z');
    // Two batches on the same machine plus load elsewhere.
    addBatch(db, { machine_id: 'mach_we1', planned_start: '2026-06-18T08:00:00.000Z', mass_kg: 60 });
    addBatch(db, { machine_id: 'mach_we1', planned_start: '2026-06-18T09:30:00.000Z', mass_kg: 60 });
    addBatch(db, { machine_id: 'mach_tun1', planned_start: '2026-06-18T08:00:00.000Z', mass_kg: 120 });
    const result = runOptimizer(db, SITE_ID, 'usr_manager', { now: NOW });
    // Apply moves, then verify no overlap on mach_we1 (60 min standard + 10 min turnaround).
    const starts = new Map<string, number>();
    const rows = db.prepare(`SELECT id, planned_start, machine_id FROM batches WHERE machine_id = 'mach_we1'`).all() as {
      id: string;
      planned_start: string;
      machine_id: string;
    }[];
    for (const row of rows) starts.set(row.id, new Date(row.planned_start).getTime());
    for (const move of result.moves) {
      if (starts.has(move.batchId)) starts.set(move.batchId, new Date(move.toStart).getTime());
    }
    const times = [...starts.values()].sort((a, b) => a - b);
    if (times.length === 2) {
      expect(times[1]! - times[0]!).toBeGreaterThanOrEqual(70 * 60_000);
    }
  });
});

describe('recommendation rules engine', () => {
  it('creates a proposed recommendation from a real optimizer evaluation', () => {
    const db = overloadedSite();
    const rec = refreshRecommendation(db, SITE_ID, { now: NOW });
    expect(rec).not.toBeNull();
    expect(rec!.status).toBe('proposed');
    const moves = JSON.parse(rec!.proposed_moves);
    expect(moves.length).toBeGreaterThan(0);
    expect(rec!.expected_peak_reduction_pct).toBeGreaterThan(0);
    expect(rec!.risk_calculation_id).toBeTruthy();
  });

  it('creates an infeasible recommendation when nothing can move', () => {
    const db = testDb();
    addTankLevel(db, 1500, '2026-06-18T07:28:00.000Z');
    for (const machine of ['mach_we1', 'mach_we2', 'mach_we3', 'mach_tun1']) {
      addBatch(db, {
        machine_id: machine,
        planned_start: '2026-06-18T08:00:00.000Z',
        earliest_start: '2026-06-18T08:00:00.000Z',
        latest_start: '2026-06-18T08:00:00.000Z',
        mass_kg: machine === 'mach_tun1' ? 120 : 60,
      });
    }
    const rec = refreshRecommendation(db, SITE_ID, { now: NOW });
    expect(rec!.status).toBe('infeasible');
    expect(JSON.parse(rec!.proposed_moves)).toHaveLength(0);
  });

  it('supersedes the open recommendation when the risk clears', () => {
    const db = overloadedSite();
    const rec = refreshRecommendation(db, SITE_ID, { now: NOW });
    expect(rec!.status).toBe('proposed');
    // Clear the schedule → risk gone.
    db.prepare(`UPDATE batches SET status = 'cancelled', updated_at = ?`).run(NOW.toISOString());
    const after = refreshRecommendation(db, SITE_ID, { now: NOW });
    expect(after).toBeNull();
    const old = db.prepare(`SELECT status FROM recommendations WHERE id = ?`).get(rec!.id) as { status: string };
    expect(old.status).toBe('superseded');
  });

  it('keeps the same recommendation while the peak window is unchanged', () => {
    const db = overloadedSite();
    const first = refreshRecommendation(db, SITE_ID, { now: NOW });
    const second = refreshRecommendation(db, SITE_ID, { now: new Date(NOW.getTime() + 60_000) });
    expect(second!.id).toBe(first!.id);
  });
});

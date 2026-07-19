import { readFileSync } from 'node:fs';
import type { DB } from '../db/db.js';
import { newId, sha256 } from '../domain/ids.js';
import { ingestRecord } from './ingest.js';
import { PROGRAM_PROFILES } from '../engine/knowledge.js';

/**
 * Historical pilot replay.
 *
 * A replay session maps the pilot dataset's timeline onto the demo session's
 * wall clock. Values are never altered; every replayed record stores the
 * original dataset timestamp in raw_records.original_timestamp, and derived
 * rows are labelled basis='replay' throughout the API.
 *
 * Honesty rule: once an operator intervention changes the schedule, recorded
 * telemetry after that point describes a day that no longer happened. The
 * session records a divergence point and stops emitting later sensor/lab
 * events instead of presenting them as live measurements.
 */

export interface ReplayEvent {
  at: string; // original dataset timestamp
  kind: 'production_batch' | 'tank_level' | 'flow_reading' | 'lab_filter_mass';
  gateway?: string; // gateway id for sensor kinds
  dedupeKey?: string;
  payload: Record<string, unknown>;
}

export interface ReplayDatasetFile {
  id: string;
  name: string;
  description: string;
  origin: string;
  datasetStart: string;
  datasetEnd: string;
  defaultAnchor: string; // dataset time mapped to "now" when a session starts
  events: ReplayEvent[];
}

const datasets = new Map<string, ReplayDatasetFile>();

export function registerDataset(db: DB, filePath: string): ReplayDatasetFile {
  const rawText = readFileSync(filePath, 'utf-8');
  const dataset = JSON.parse(rawText) as ReplayDatasetFile;
  const checksum = sha256(rawText);
  datasets.set(dataset.id, dataset);
  const existing = db.prepare(`SELECT id, checksum FROM replay_datasets WHERE id = ?`).get(dataset.id) as
    | { id: string; checksum: string }
    | undefined;
  if (existing && existing.checksum !== checksum) {
    throw new Error(
      `Replay dataset ${dataset.id} on disk does not match the registered checksum — replay values must not change.`,
    );
  }
  if (!existing) {
    db.prepare(
      `INSERT INTO replay_datasets (id, name, description, origin, dataset_start, dataset_end, event_count, checksum)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      dataset.id,
      dataset.name,
      dataset.description,
      dataset.origin,
      dataset.datasetStart,
      dataset.datasetEnd,
      dataset.events.length,
      checksum,
    );
  }
  return dataset;
}

export function getDataset(id: string): ReplayDatasetFile | null {
  return datasets.get(id) ?? null;
}

interface SessionRow {
  id: string;
  dataset_id: string;
  site_id: string;
  started_by: string;
  started_at: string;
  speed: number;
  anchor_dataset_time: string;
  status: string;
  cursor_index: number;
  paused_at: string | null;
  diverged_at_dataset_time: string | null;
  divergence_note: string | null;
}

/** dataset time -> session wall time */
export function toSessionTime(session: SessionRow, datasetIso: string): Date {
  const anchor = new Date(session.anchor_dataset_time).getTime();
  const started = new Date(session.started_at).getTime();
  const t = new Date(datasetIso).getTime();
  return new Date(started + (t - anchor) / session.speed);
}

/** session wall time -> dataset time */
export function toDatasetTime(session: SessionRow, wallTime: Date): Date {
  const anchor = new Date(session.anchor_dataset_time).getTime();
  const started = new Date(session.started_at).getTime();
  return new Date(anchor + (wallTime.getTime() - started) * session.speed);
}

export function activeSession(db: DB, siteId: string): SessionRow | null {
  const row = db
    .prepare(
      `SELECT * FROM replay_sessions WHERE site_id = ? AND status IN ('running','paused')
       ORDER BY started_at DESC LIMIT 1`,
    )
    .get(siteId) as SessionRow | undefined;
  return row ?? null;
}

export function startSession(
  db: DB,
  opts: { datasetId: string; siteId: string; startedBy: string; speed?: number; now?: Date },
): SessionRow {
  const dataset = datasets.get(opts.datasetId);
  if (!dataset) throw Object.assign(new Error(`Unknown replay dataset ${opts.datasetId}`), { statusCode: 404 });
  const existing = activeSession(db, opts.siteId);
  if (existing) {
    throw Object.assign(new Error(`A replay session (${existing.id}) is already active for this site.`), {
      statusCode: 409,
    });
  }
  // Operational timestamps map 1:1 onto the session clock. Compressing time
  // (speed ≠ 1) would squeeze the day's inflow against an uncompressed
  // 20 L/min membrane and falsify every capacity calculation, so replay always
  // runs live-paced; the anchor positions the session just before the peak.
  const speed = 1;
  void opts.speed;
  const now = opts.now ?? new Date();
  const id = newId('rps');
  db.prepare(
    `INSERT INTO replay_sessions (id, dataset_id, site_id, started_by, started_at, speed, anchor_dataset_time, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'running')`,
  ).run(id, opts.datasetId, opts.siteId, opts.startedBy, now.toISOString(), speed, dataset.defaultAnchor);
  const session = db.prepare(`SELECT * FROM replay_sessions WHERE id = ?`).get(id) as SessionRow;
  tickSession(db, session.id, now);
  return db.prepare(`SELECT * FROM replay_sessions WHERE id = ?`).get(id) as SessionRow;
}

/**
 * Advance a running session: ingest every dataset event whose mapped session
 * time has passed. Production-batch events have their operational timestamps
 * mapped onto the session clock (originals preserved in the payload and in
 * original_timestamp); values are copied verbatim.
 */
export function tickSession(db: DB, sessionId: string, now: Date = new Date()): { emitted: number; skipped: number } {
  const session = db.prepare(`SELECT * FROM replay_sessions WHERE id = ?`).get(sessionId) as SessionRow | undefined;
  if (!session || session.status !== 'running') return { emitted: 0, skipped: 0 };
  const dataset = datasets.get(session.dataset_id);
  if (!dataset) return { emitted: 0, skipped: 0 };

  let emitted = 0;
  let skipped = 0;
  let cursor = session.cursor_index;
  const divergence = session.diverged_at_dataset_time ? new Date(session.diverged_at_dataset_time).getTime() : null;

  while (cursor < dataset.events.length) {
    const event = dataset.events[cursor]!;
    const mapped = toSessionTime(session, event.at);
    if (mapped > now) break;

    const isTelemetry = event.kind !== 'production_batch';
    if (divergence != null && isTelemetry && new Date(event.at).getTime() > divergence) {
      skipped += 1;
      cursor += 1;
      continue;
    }

    let payload: Record<string, unknown> = { ...event.payload };
    if (event.kind === 'production_batch') {
      payload = {
        ...event.payload,
        planned_start: toSessionTime(session, event.payload.planned_start as string).toISOString(),
        earliest_start: toSessionTime(session, event.payload.earliest_start as string).toISOString(),
        latest_start: toSessionTime(session, event.payload.latest_start as string).toISOString(),
        _replay_original_times: {
          planned_start: event.payload.planned_start,
          earliest_start: event.payload.earliest_start,
          latest_start: event.payload.latest_start,
        },
      };
    }
    if (event.kind === 'lab_filter_mass') {
      payload = {
        ...event.payload,
        sampled_at: toSessionTime(session, event.payload.sampled_at as string).toISOString(),
        _replay_original_times: { sampled_at: event.payload.sampled_at },
      };
    }

    ingestRecord(
      db,
      {
        siteId: session.site_id,
        source: 'replay',
        gatewayId: event.gateway ?? null,
        kind: event.kind,
        payload,
        recordedAt: mapped.toISOString(),
        dedupeKey: event.dedupeKey ? `${session.id}:${event.dedupeKey}` : null,
        originalTimestamp: event.at,
        replayDatasetId: session.dataset_id,
      },
      now,
    );
    if (event.gateway) {
      db.prepare(`UPDATE gateways SET last_seen_at = ?, status = 'online' WHERE id = ?`).run(
        mapped.toISOString(),
        event.gateway,
      );
    }
    emitted += 1;
    cursor += 1;
  }

  const finished = cursor >= dataset.events.length;
  db.prepare(`UPDATE replay_sessions SET cursor_index = ?, status = ? WHERE id = ?`).run(
    cursor,
    finished ? 'completed' : 'running',
    sessionId,
  );
  syncBatchStatuses(db, session.site_id, now);
  return { emitted, skipped };
}

export function pauseSession(db: DB, sessionId: string, now: Date = new Date()): void {
  db.prepare(`UPDATE replay_sessions SET status = 'paused', paused_at = ? WHERE id = ? AND status = 'running'`).run(
    now.toISOString(),
    sessionId,
  );
}

export function stopSession(db: DB, sessionId: string): void {
  db.prepare(`UPDATE replay_sessions SET status = 'stopped' WHERE id = ? AND status IN ('running','paused')`).run(
    sessionId,
  );
}

/**
 * Record that operator action changed the schedule at `now`: recorded pilot
 * telemetry after the corresponding dataset time is no longer emitted.
 */
export function markDivergence(db: DB, siteId: string, note: string, now: Date = new Date()): void {
  const session = activeSession(db, siteId);
  if (!session || session.diverged_at_dataset_time) return;
  const datasetTime = toDatasetTime(session, now).toISOString();
  db.prepare(
    `UPDATE replay_sessions SET diverged_at_dataset_time = ?, divergence_note = ? WHERE id = ?`,
  ).run(datasetTime, note, session.id);
}

/**
 * Operational batch status follows the clock: scheduled → running → draining →
 * completed. This is derived operational state, not evidence.
 */
export function syncBatchStatuses(db: DB, siteId: string, now: Date): void {
  const rows = db
    .prepare(`SELECT id, program, planned_start, status FROM batches WHERE site_id = ? AND status IN ('scheduled','running','draining')`)
    .all(siteId) as { id: string; program: string; planned_start: string; status: string }[];
  for (const row of rows) {
    const profile = PROGRAM_PROFILES[row.program];
    if (!profile) continue;
    const start = new Date(row.planned_start).getTime();
    const end = start + profile.durationMin * 60_000;
    const firstDrain = start + profile.durationMin * (profile.drains[0]?.atFraction ?? 0.5) * 60_000;
    let status = row.status;
    if (now.getTime() >= end) status = 'completed';
    else if (now.getTime() >= firstDrain) status = 'draining';
    else if (now.getTime() >= start) status = 'running';
    else status = 'scheduled';
    if (status !== row.status) {
      db.prepare(`UPDATE batches SET status = ?, updated_at = ? WHERE id = ?`).run(status, now.toISOString(), row.id);
    }
  }
}

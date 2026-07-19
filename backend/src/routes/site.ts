import type { FastifyInstance } from 'fastify';
import { requireAuth } from '../services/auth.js';
import { buildForecast, loadBatch } from '../engine/forecast.js';
import { refreshRecommendation } from '../engine/recommend.js';
import { activeSession, tickSession, syncBatchStatuses, getDataset } from '../services/replay.js';
import { verifyLedger } from '../services/ledger.js';
import { serializeBatch, serializeRecommendation } from '../serialize.js';
import type { RecommendationRow } from '../engine/recommend.js';

const GATEWAY_OFFLINE_MIN = 15;

/** Advance any running replay and derived batch states before reads. */
function advance(app: FastifyInstance, siteId: string): void {
  const session = activeSession(app.db, siteId);
  if (session && session.status === 'running') {
    tickSession(app.db, session.id, app.now());
  } else {
    syncBatchStatuses(app.db, siteId, app.now());
  }
}

function replayContext(app: FastifyInstance, siteId: string) {
  const session = activeSession(app.db, siteId);
  if (!session) return null;
  const dataset = app.db
    .prepare(`SELECT * FROM replay_datasets WHERE id = ?`)
    .get(session.dataset_id) as Record<string, unknown> | undefined;
  const file = getDataset(session.dataset_id);
  return {
    sessionId: session.id,
    status: session.status,
    speed: session.speed,
    startedAt: session.started_at,
    anchorDatasetTime: session.anchor_dataset_time,
    divergedAtDatasetTime: session.diverged_at_dataset_time,
    divergenceNote: session.divergence_note,
    dataset: dataset
      ? {
          id: dataset.id,
          name: dataset.name,
          origin: dataset.origin,
          datasetStart: dataset.dataset_start,
          datasetEnd: dataset.dataset_end,
          eventCount: dataset.event_count,
          checksum: dataset.checksum,
        }
      : null,
    progress: file ? Math.min(1, session.cursor_index / file.events.length) : null,
  };
}

export async function siteRoutes(app: FastifyInstance): Promise<void> {
  const auth = { preHandler: [requireAuth(app.db)] };

  /** The composed Shift Pulse payload: forecast, batches, recommendation, replay context. */
  app.get<{ Params: { siteId: string } }>('/api/sites/:siteId/shift-pulse', auth, async (req, reply) => {
    const started = process.hrtime.bigint();
    const { siteId } = req.params;
    const site = app.db.prepare(`SELECT * FROM sites WHERE id = ?`).get(siteId) as
      | Record<string, unknown>
      | undefined;
    if (!site) return reply.code(404).send({ error: 'not_found', message: `Unknown site ${siteId}.` });

    advance(app, siteId);
    const now = app.now();
    const forecast = buildForecast(app.db, siteId, { now });
    const recRow = refreshRecommendation(app.db, siteId, { now, forecast });

    const batchRows = app.db
      .prepare(
        `SELECT * FROM batches WHERE site_id = ? AND status IN ('scheduled','running','draining','completed')
         ORDER BY planned_start`,
      )
      .all(siteId) as Record<string, unknown>[];
    const batches = batchRows.map((row) => {
      const batch = loadBatch(row);
      return serializeBatch(app.db, batch, forecast.batchBurdens[batch.id] ?? null);
    });

    const durationMs = Number(process.hrtime.bigint() - started) / 1e6;
    return {
      serverTime: now.toISOString(),
      site: {
        id: site.id,
        name: site.name,
        timezone: site.timezone,
        tankCapacityL: site.holding_tank_capacity_l,
        treatmentThroughputLMin: site.treatment_throughput_l_min,
        captureEfficiency: site.treatment_capture_efficiency,
        captureEfficiencyEvidence: site.capture_efficiency_evidence,
      },
      replay: replayContext(app, siteId),
      forecast,
      recommendation: recRow ? serializeRecommendation(recRow) : null,
      batches,
      durationMs,
    };
  });

  app.get<{ Params: { siteId: string; batchId: string } }>(
    '/api/sites/:siteId/batches/:batchId',
    auth,
    async (req, reply) => {
      const { siteId, batchId } = req.params;
      advance(app, siteId);
      const row = app.db
        .prepare(`SELECT * FROM batches WHERE site_id = ? AND id = ?`)
        .get(siteId, batchId) as Record<string, unknown> | undefined;
      if (!row) return reply.code(404).send({ error: 'not_found', message: `Unknown batch ${batchId}.` });
      const batch = loadBatch(row);
      const calc = app.db
        .prepare(
          `SELECT * FROM calculations WHERE subject_kind = 'batch_burden' AND subject_id = ?
           ORDER BY computed_at DESC LIMIT 1`,
        )
        .get(batchId) as Record<string, unknown> | undefined;
      const burden = calc
        ? {
            value: calc.value as number | null,
            unit: calc.unit as string,
            evidence: calc.evidence,
            basis: calc.evidence === 'unavailable' ? null : ('calculation' as const),
            range: calc.low != null ? { low: calc.low, high: calc.high } : null,
            calculationId: calc.id,
            sourceRecordIds: JSON.parse(calc.source_record_ids as string),
            asOf: calc.computed_at,
            stale: false,
          }
        : null;
      const sourceRecord = app.db
        .prepare(`SELECT id, source, kind, recorded_at, received_at, original_timestamp, quality, payload FROM raw_records WHERE id = ?`)
        .get(batch.sourceRecordId);
      return { batch: serializeBatch(app.db, batch, burden as never), sourceRecord };
    },
  );

  /** Full provenance chain for one calculation. */
  app.get<{ Params: { siteId: string; calcId: string } }>(
    '/api/sites/:siteId/evidence/:calcId',
    auth,
    async (req, reply) => {
      const { calcId } = req.params;
      const calc = app.db.prepare(`SELECT * FROM calculations WHERE id = ?`).get(calcId) as
        | Record<string, unknown>
        | undefined;
      if (!calc) {
        return reply.code(404).send({
          error: 'not_found',
          message: `No calculation ${calcId}. The value may not have been computed yet.`,
        });
      }
      const formula = app.db.prepare(`SELECT * FROM formulas WHERE id = ?`).get(calc.formula_id);
      const coefficientIds = JSON.parse(calc.coefficient_ids as string) as string[];
      const coefficients = coefficientIds
        .filter((id) => id.includes('@'))
        .map((id) => app.db.prepare(`SELECT * FROM coefficients WHERE id = ?`).get(id))
        .filter(Boolean);
      const sourceRecordIds = JSON.parse(calc.source_record_ids as string) as string[];
      const sourceRecords = sourceRecordIds
        .map((id) =>
          app.db
            .prepare(
              `SELECT id, source, kind, recorded_at, received_at, original_timestamp, replay_dataset_id, quality, quality_note, payload
               FROM raw_records WHERE id = ?`,
            )
            .get(id),
        )
        .filter(Boolean);
      return {
        calculation: {
          id: calc.id,
          subjectKind: calc.subject_kind,
          subjectId: calc.subject_id,
          formulaId: calc.formula_id,
          inputs: JSON.parse(calc.inputs as string),
          assumptions: JSON.parse(calc.assumptions as string),
          value: calc.value,
          low: calc.low,
          high: calc.high,
          unit: calc.unit,
          evidence: calc.evidence,
          quality: calc.quality,
          missingReason: calc.missing_reason,
          computedAt: calc.computed_at,
        },
        formula,
        coefficients,
        sourceRecords,
      };
    },
  );

  app.get<{ Params: { siteId: string }; Querystring: { limit?: string } }>(
    '/api/sites/:siteId/ledger',
    auth,
    async (req) => {
      const limit = Math.min(Number(req.query.limit ?? 50), 200);
      const entries = app.db
        .prepare(`SELECT * FROM action_ledger WHERE site_id = ? ORDER BY seq DESC LIMIT ?`)
        .all(req.params.siteId, limit) as Record<string, unknown>[];
      return {
        chain: verifyLedger(app.db),
        entries: entries.map((e) => ({
          seq: e.seq,
          id: e.id,
          at: e.at,
          actorName: e.actor_name,
          action: e.action,
          subjectKind: e.subject_kind,
          subjectId: e.subject_id,
          detail: JSON.parse(e.detail as string),
          hash: e.hash,
        })),
      };
    },
  );

  /** System health: gateways, calibrations, lab results, replay, data freshness. */
  app.get<{ Params: { siteId: string } }>('/api/sites/:siteId/system', auth, async (req) => {
    const { siteId } = req.params;
    advance(app, siteId);
    const now = app.now();

    const gateways = (
      app.db.prepare(`SELECT * FROM gateways WHERE site_id = ?`).all(siteId) as Record<string, unknown>[]
    ).map((g) => {
      const lastSeen = g.last_seen_at ? new Date(g.last_seen_at as string) : null;
      const offline = !lastSeen || (now.getTime() - lastSeen.getTime()) / 60_000 > GATEWAY_OFFLINE_MIN;
      const calibration = app.db
        .prepare(`SELECT * FROM calibrations WHERE gateway_id = ? ORDER BY expires_at DESC LIMIT 1`)
        .get(g.id) as Record<string, unknown> | undefined;
      const calibrationExpired = calibration ? new Date(calibration.expires_at as string) < now : true;
      return {
        id: g.id,
        name: g.name,
        kind: g.kind,
        lastSeenAt: g.last_seen_at,
        status: offline ? 'offline' : 'online',
        calibration: calibration
          ? {
              performedAt: calibration.performed_at,
              expiresAt: calibration.expires_at,
              certificateRef: calibration.certificate_ref,
              expired: calibrationExpired,
            }
          : null,
      };
    });

    const labs = (
      app.db
        .prepare(`SELECT * FROM lab_results WHERE site_id = ? ORDER BY sampled_at DESC LIMIT 20`)
        .all(siteId) as Record<string, unknown>[]
    ).map((l) => ({
      id: l.id,
      samplePoint: l.sample_point,
      sampledAt: l.sampled_at,
      analyte: l.analyte,
      value: l.value,
      unit: l.unit,
      method: l.method,
      status: l.status,
      reviewedBy: l.reviewed_by,
      reviewedAt: l.reviewed_at,
      rejectionReason: l.rejection_reason,
      rawRecordId: l.raw_record_id,
    }));

    const recentRecords = app.db
      .prepare(
        `SELECT source, kind, quality, COUNT(*) as n FROM raw_records
         WHERE site_id = ? GROUP BY source, kind, quality ORDER BY n DESC`,
      )
      .all(siteId);

    const datasets = app.db.prepare(`SELECT * FROM replay_datasets`).all() as Record<string, unknown>[];

    return {
      serverTime: now.toISOString(),
      gateways,
      labs,
      recordCounts: recentRecords,
      replay: replayContext(app, siteId),
      availableDatasets: datasets.map((d) => ({
        id: d.id,
        name: d.name,
        description: d.description,
        origin: d.origin,
        datasetStart: d.dataset_start,
        datasetEnd: d.dataset_end,
        eventCount: d.event_count,
        checksum: d.checksum,
      })),
    };
  });
}

export type { RecommendationRow };

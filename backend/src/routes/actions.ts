import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth, requireRole } from '../services/auth.js';
import { runOptimizer } from '../engine/optimizer.js';
import { buildForecast } from '../engine/forecast.js';
import { refreshRecommendation, type RecommendationRow } from '../engine/recommend.js';
import { appendLedger } from '../services/ledger.js';
import { startSession, pauseSession, stopSession, activeSession, markDivergence, tickSession } from '../services/replay.js';
import { ingestRecord } from '../services/ingest.js';
import { serializeRecommendation } from '../serialize.js';
import { newId } from '../domain/ids.js';

export async function actionRoutes(app: FastifyInstance): Promise<void> {
  const auth = requireAuth(app.db);

  /**
   * The centre of the product: a manager approves a recommendation.
   * The real optimizer runs, the schedule is applied, risk is recalculated,
   * and every step lands in the Action Ledger. Nothing is pre-computed.
   */
  app.post<{ Params: { siteId: string; recId: string } }>(
    '/api/sites/:siteId/recommendations/:recId/approve',
    { preHandler: [auth, requireRole('manager')] },
    async (req, reply) => {
      const started = process.hrtime.bigint();
      const { siteId, recId } = req.params;
      const now = app.now();

      const rec = app.db
        .prepare(`SELECT * FROM recommendations WHERE id = ? AND site_id = ?`)
        .get(recId, siteId) as RecommendationRow | undefined;
      if (!rec) return reply.code(404).send({ error: 'not_found', message: `Unknown recommendation ${recId}.` });
      if (rec.status !== 'proposed') {
        return reply.code(409).send({
          error: 'invalid_state',
          message: `This recommendation is ${rec.status} and can no longer be approved.`,
        });
      }

      // 1. Record the approval decision.
      app.db
        .prepare(`UPDATE recommendations SET status = 'approved', decided_by = ?, decided_at = ? WHERE id = ?`)
        .run(req.user.id, now.toISOString(), recId);
      appendLedger(app.db, {
        siteId,
        actorId: req.user.id,
        actorName: req.user.name,
        action: 'recommendation.approved',
        subjectKind: 'recommendation',
        subjectId: recId,
        detail: { title: rec.title, peakWindow: [rec.peak_window_start, rec.peak_window_end] },
        at: now,
      });

      // 2. Run the real optimizer against the current state.
      const run = runOptimizer(app.db, siteId, req.user.id, { now, recommendationId: recId });

      if (run.status === 'infeasible' || run.status === 'failed') {
        app.db
          .prepare(`UPDATE recommendations SET status = 'infeasible', optimizer_run_id = ? WHERE id = ?`)
          .run(run.runId, recId);
        appendLedger(app.db, {
          siteId,
          actorId: req.user.id,
          actorName: req.user.name,
          action: run.status === 'failed' ? 'optimizer.failed' : 'optimizer.infeasible',
          subjectKind: 'optimizer_run',
          subjectId: run.runId ?? 'unknown',
          detail: { reasons: run.infeasibleReasons, durationMs: run.durationMs },
          at: now,
        });
        const durationMs = Number(process.hrtime.bigint() - started) / 1e6;
        return reply.code(422).send({
          error: run.status === 'failed' ? 'optimizer_failed' : 'optimizer_infeasible',
          message:
            run.status === 'failed'
              ? 'The optimizer failed to complete. No schedule changes were made.'
              : 'The schedule state changed since this recommendation was created and no feasible improvement exists now. No changes were made.',
          optimizerRun: run,
          durationMs,
        });
      }

      // 3. Apply the accepted moves to the schedule.
      const applyTxn = app.db.transaction(() => {
        for (const move of run.moves) {
          app.db
            .prepare(`UPDATE batches SET planned_start = ?, updated_at = ? WHERE id = ? AND site_id = ?`)
            .run(move.toStart, now.toISOString(), move.batchId, siteId);
        }
        // Authorized manual schedule-change record (audit evidence of the change itself).
        ingestRecord(
          app.db,
          {
            siteId,
            source: 'manual',
            kind: 'schedule_change',
            payload: {
              recommendation_id: recId,
              optimizer_run_id: run.runId,
              authorized_by: req.user.id,
              moves: run.moves,
            },
            recordedAt: now.toISOString(),
            dedupeKey: `schedule-change-${run.runId}`,
          },
          now,
        );
        app.db
          .prepare(`UPDATE recommendations SET status = 'applied', optimizer_run_id = ? WHERE id = ?`)
          .run(run.runId, recId);
      });
      applyTxn();

      appendLedger(app.db, {
        siteId,
        actorId: req.user.id,
        actorName: req.user.name,
        action: 'schedule.applied',
        subjectKind: 'optimizer_run',
        subjectId: run.runId!,
        detail: {
          moves: run.moves,
          objectiveBeforeL: run.objectiveBefore,
          objectiveAfterL: run.objectiveAfter,
          optimizerDurationMs: run.durationMs,
          optimizerStatus: run.status,
        },
        at: now,
      });

      // 4. Replay honesty: recorded telemetry after this point no longer
      //    describes the intervened schedule.
      const siteTz = (app.db.prepare(`SELECT timezone FROM sites WHERE id = ?`).get(siteId) as { timezone: string })
        .timezone;
      const atLocal = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: siteTz });
      markDivergence(
        app.db,
        siteId,
        `Schedule intervention applied at ${atLocal} (${run.moves.length} move${run.moves.length === 1 ? '' : 's'}). Recorded pilot telemetry after this point is withheld because it reflects the original, un-intervened day.`,
        now,
      );

      // 5. Recalculate risk from the new schedule.
      const forecast = buildForecast(app.db, siteId, { now });
      const recAfter = refreshRecommendation(app.db, siteId, { now, forecast });

      const durationMs = Number(process.hrtime.bigint() - started) / 1e6;
      return {
        applied: true,
        optimizerRun: run,
        forecast,
        recommendation: recAfter ? serializeRecommendation(recAfter) : null,
        durationMs,
      };
    },
  );

  app.post<{ Params: { siteId: string; recId: string }; Body: { reason?: string } }>(
    '/api/sites/:siteId/recommendations/:recId/dismiss',
    { preHandler: [auth, requireRole('manager')] },
    async (req, reply) => {
      const { siteId, recId } = req.params;
      const now = app.now();
      const rec = app.db
        .prepare(`SELECT * FROM recommendations WHERE id = ? AND site_id = ?`)
        .get(recId, siteId) as RecommendationRow | undefined;
      if (!rec) return reply.code(404).send({ error: 'not_found', message: `Unknown recommendation ${recId}.` });
      if (rec.status !== 'proposed' && rec.status !== 'infeasible') {
        return reply.code(409).send({ error: 'invalid_state', message: `This recommendation is ${rec.status}.` });
      }
      app.db
        .prepare(`UPDATE recommendations SET status = 'dismissed', decided_by = ?, decided_at = ? WHERE id = ?`)
        .run(req.user.id, now.toISOString(), recId);
      appendLedger(app.db, {
        siteId,
        actorId: req.user.id,
        actorName: req.user.name,
        action: 'recommendation.dismissed',
        subjectKind: 'recommendation',
        subjectId: recId,
        detail: { reason: (req.body as { reason?: string })?.reason ?? null },
        at: now,
      });
      return { dismissed: true };
    },
  );

  // ------------------------------------------------------------------ replay
  // `speed` is accepted for API compatibility but ignored: replay is always
  // live-paced so capacity physics stay truthful (see services/replay.ts).
  const startSchema = z.object({ datasetId: z.string(), speed: z.number().optional() });

  app.post<{ Params: { siteId: string } }>(
    '/api/sites/:siteId/replay/start',
    { preHandler: [auth, requireRole('operator')] },
    async (req, reply) => {
      const parsed = startSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'invalid_request', message: 'datasetId is required.' });
      }
      const now = app.now();
      const session = startSession(app.db, {
        datasetId: parsed.data.datasetId,
        siteId: req.params.siteId,
        startedBy: req.user.id,
        speed: parsed.data.speed,
        now,
      });
      appendLedger(app.db, {
        siteId: req.params.siteId,
        actorId: req.user.id,
        actorName: req.user.name,
        action: 'replay.started',
        subjectKind: 'replay_session',
        subjectId: session.id,
        detail: { datasetId: parsed.data.datasetId, speed: session.speed, anchorDatasetTime: session.anchor_dataset_time },
        at: now,
      });
      return { session };
    },
  );

  for (const op of ['pause', 'stop'] as const) {
    app.post<{ Params: { siteId: string } }>(
      `/api/sites/:siteId/replay/${op}`,
      { preHandler: [auth, requireRole('operator')] },
      async (req, reply) => {
        const session = activeSession(app.db, req.params.siteId);
        if (!session) {
          return reply.code(404).send({ error: 'not_found', message: 'No active replay session.' });
        }
        const now = app.now();
        if (op === 'pause') {
          if (session.status === 'paused') {
            return reply.code(409).send({ error: 'invalid_state', message: 'The replay is already paused.' });
          }
          pauseSession(app.db, session.id, now);
        } else {
          stopSession(app.db, session.id);
        }
        appendLedger(app.db, {
          siteId: req.params.siteId,
          actorId: req.user.id,
          actorName: req.user.name,
          action: `replay.${op === 'pause' ? 'paused' : 'stopped'}`,
          subjectKind: 'replay_session',
          subjectId: session.id,
          detail: {},
          at: now,
        });
        return { ok: true };
      },
    );
  }

  // --------------------------------------------------------------------- lab
  const reviewSchema = z.object({
    decision: z.enum(['approved', 'rejected']),
    reason: z.string().min(3).optional(),
  });

  app.post<{ Params: { siteId: string; labId: string } }>(
    '/api/sites/:siteId/labs/:labId/review',
    { preHandler: [auth, requireRole('manager')] },
    async (req, reply) => {
      const parsed = reviewSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'invalid_request', message: 'decision must be approved or rejected.' });
      }
      if (parsed.data.decision === 'rejected' && !parsed.data.reason) {
        return reply.code(400).send({ error: 'invalid_request', message: 'A rejection requires a reason.' });
      }
      const lab = app.db
        .prepare(`SELECT * FROM lab_results WHERE id = ? AND site_id = ?`)
        .get(req.params.labId, req.params.siteId) as Record<string, unknown> | undefined;
      if (!lab) return reply.code(404).send({ error: 'not_found', message: 'Unknown lab result.' });
      if (lab.status !== 'pending') {
        return reply.code(409).send({ error: 'invalid_state', message: `This result is already ${lab.status}.` });
      }
      const now = app.now();
      app.db
        .prepare(`UPDATE lab_results SET status = ?, reviewed_by = ?, reviewed_at = ?, rejection_reason = ? WHERE id = ?`)
        .run(parsed.data.decision, req.user.id, now.toISOString(), parsed.data.reason ?? null, req.params.labId);
      appendLedger(app.db, {
        siteId: req.params.siteId,
        actorId: req.user.id,
        actorName: req.user.name,
        action: `lab.${parsed.data.decision}`,
        subjectKind: 'lab_result',
        subjectId: req.params.labId,
        detail: { samplePoint: lab.sample_point, value: lab.value, unit: lab.unit, reason: parsed.data.reason ?? null },
        at: now,
      });
      return { ok: true };
    },
  );

  // ------------------------------------------------------- production import
  app.post<{ Params: { siteId: string } }>(
    '/api/sites/:siteId/imports/production',
    { preHandler: [auth, requireRole('operator')] },
    async (req, reply) => {
      const body = req.body as { records?: unknown[] };
      if (!Array.isArray(body?.records) || body.records.length === 0) {
        return reply.code(400).send({ error: 'invalid_request', message: 'records[] is required.' });
      }
      if (body.records.length > 500) {
        return reply.code(400).send({ error: 'invalid_request', message: 'At most 500 records per import.' });
      }
      const now = app.now();
      const results = body.records.map((record) =>
        ingestRecord(
          app.db,
          {
            siteId: req.params.siteId,
            source: 'import',
            kind: 'production_batch',
            payload: record,
            recordedAt: now.toISOString(),
            dedupeKey: (record as { external_ref?: string })?.external_ref ?? null,
          },
          now,
        ),
      );
      const accepted = results.filter((r) => r.accepted).length;
      appendLedger(app.db, {
        siteId: req.params.siteId,
        actorId: req.user.id,
        actorName: req.user.name,
        action: 'import.production',
        subjectKind: 'import',
        subjectId: newId('imp'),
        detail: {
          submitted: results.length,
          accepted,
          rejected: results.filter((r) => r.quality === 'invalid_rejected').length,
          duplicates: results.filter((r) => r.quality === 'duplicate_discarded').length,
        },
        at: now,
      });
      return { results, accepted, total: results.length };
    },
  );

  // Manual replay tick (useful for demos and tests; normally the server timer does this).
  app.post<{ Params: { siteId: string } }>(
    '/api/sites/:siteId/replay/tick',
    { preHandler: [auth, requireRole('operator')] },
    async (req, reply) => {
      const session = activeSession(app.db, req.params.siteId);
      if (!session) return reply.code(404).send({ error: 'not_found', message: 'No active replay session.' });
      return tickSession(app.db, session.id, app.now());
    },
  );
}

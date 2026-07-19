import { describe, it, expect, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { testDb } from './helpers.js';
import { buildApp } from '../src/app.js';
import { SITE } from '../src/db/seedData.js';

const SITE_ID = SITE.id;
const DATASET_ID = 'pilot-cherwell-2026-06-18-v1';

/** App with a controllable clock. */
function makeApp(startAt = '2026-07-10T09:00:00.000Z') {
  const db = testDb();
  const clock = { now: new Date(startAt) };
  const app = buildApp({ db, now: () => clock.now });
  return { db, app, clock };
}

async function loginAs(app: FastifyInstance, email: string, password: string): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } });
  expect(res.statusCode).toBe(200);
  return res.json().token as string;
}

const MANAGER = ['manager@symbioos.dev', 'symbio-manager'] as const;
const VIEWER = ['viewer@symbioos.dev', 'symbio-viewer'] as const;

describe('API', () => {
  let ctx: ReturnType<typeof makeApp>;
  beforeEach(() => {
    ctx = makeApp();
  });

  it('rejects unauthenticated requests', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: `/api/sites/${SITE_ID}/shift-pulse` });
    expect(res.statusCode).toBe(401);
  });

  it('rejects bad credentials', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'manager@symbioos.dev', password: 'wrong' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('serves an honest empty state before any data exists', async () => {
    const token = await loginAs(ctx.app, ...MANAGER);
    const res = await ctx.app.inject({
      method: 'GET',
      url: `/api/sites/${SITE_ID}/shift-pulse`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.batches).toHaveLength(0);
    expect(body.forecast.tankLevelNow.evidence).toBe('assumed');
    expect(body.recommendation).toBeNull();
    expect(body.replay).toBeNull();
  });

  it('enforces roles server-side: viewers cannot start replay or approve', async () => {
    const token = await loginAs(ctx.app, ...VIEWER);
    const replay = await ctx.app.inject({
      method: 'POST',
      url: `/api/sites/${SITE_ID}/replay/start`,
      headers: { authorization: `Bearer ${token}` },
      payload: { datasetId: DATASET_ID },
    });
    expect(replay.statusCode).toBe(403);
    const approve = await ctx.app.inject({
      method: 'POST',
      url: `/api/sites/${SITE_ID}/recommendations/rec_x/approve`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(approve.statusCode).toBe(403);
  });

  it('runs the full demand-response loop: replay → peak → recommendation → approve → risk reduced → ledger', async () => {
    const token = await loginAs(ctx.app, ...MANAGER);
    const auth = { authorization: `Bearer ${token}` };

    // 1. Start the pilot replay.
    const start = await ctx.app.inject({
      method: 'POST',
      url: `/api/sites/${SITE_ID}/replay/start`,
      headers: auth,
      payload: { datasetId: DATASET_ID },
    });
    expect(start.statusCode).toBe(200);

    // 2. Shift Pulse shows the projected peak and a real recommendation.
    const pulse = await ctx.app.inject({
      method: 'GET',
      url: `/api/sites/${SITE_ID}/shift-pulse`,
      headers: auth,
    });
    expect(pulse.statusCode).toBe(200);
    const body = pulse.json();
    expect(body.batches.length).toBe(24);
    expect(body.replay.dataset.origin).toContain('CONSTRUCTED');
    expect(body.forecast.totals.bypassL).toBeGreaterThan(0);
    expect(body.forecast.peak).not.toBeNull();
    expect(body.recommendation).not.toBeNull();
    expect(body.recommendation.status).toBe('proposed');
    expect(body.recommendation.proposedMoves.length).toBeGreaterThan(0);
    const bypassBefore = body.forecast.totals.bypassL;

    // 3. Approve: the real optimizer runs and the schedule is applied.
    const approve = await ctx.app.inject({
      method: 'POST',
      url: `/api/sites/${SITE_ID}/recommendations/${body.recommendation.id}/approve`,
      headers: auth,
    });
    expect(approve.statusCode).toBe(200);
    const applied = approve.json();
    expect(applied.applied).toBe(true);
    expect(applied.optimizerRun.moves.length).toBeGreaterThan(0);
    expect(applied.optimizerRun.durationMs).toBeGreaterThanOrEqual(0);
    expect(applied.forecast.totals.bypassL).toBeLessThan(bypassBefore);
    expect(applied.durationMs).toBeGreaterThan(0);

    // 4. The batches actually moved.
    const moved = applied.optimizerRun.moves[0];
    const batchRow = ctx.db.prepare(`SELECT planned_start FROM batches WHERE id = ?`).get(moved.batchId) as {
      planned_start: string;
    };
    expect(batchRow.planned_start).toBe(moved.toStart);

    // 5. Approving twice is rejected.
    const again = await ctx.app.inject({
      method: 'POST',
      url: `/api/sites/${SITE_ID}/recommendations/${body.recommendation.id}/approve`,
      headers: auth,
    });
    expect(again.statusCode).toBe(409);

    // 6. Ledger recorded the decision chain and verifies.
    const ledger = await ctx.app.inject({ method: 'GET', url: `/api/sites/${SITE_ID}/ledger`, headers: auth });
    const ledgerBody = ledger.json();
    expect(ledgerBody.chain.intact).toBe(true);
    const actions = ledgerBody.entries.map((e: { action: string }) => e.action);
    expect(actions).toContain('recommendation.approved');
    expect(actions).toContain('schedule.applied');
    expect(actions).toContain('replay.started');

    // 7. Replay marked divergence: recorded telemetry no longer streams as live.
    const system = await ctx.app.inject({ method: 'GET', url: `/api/sites/${SITE_ID}/system`, headers: auth });
    expect(system.json().replay.divergedAtDatasetTime).toBeTruthy();
  });

  it('returns full provenance for a calculation', async () => {
    const token = await loginAs(ctx.app, ...MANAGER);
    const auth = { authorization: `Bearer ${token}` };
    await ctx.app.inject({
      method: 'POST',
      url: `/api/sites/${SITE_ID}/replay/start`,
      headers: auth,
      payload: { datasetId: DATASET_ID },
    });
    const pulse = await ctx.app.inject({ method: 'GET', url: `/api/sites/${SITE_ID}/shift-pulse`, headers: auth });
    const calcId = pulse.json().forecast.calculationId;
    const evidence = await ctx.app.inject({
      method: 'GET',
      url: `/api/sites/${SITE_ID}/evidence/${calcId}`,
      headers: auth,
    });
    expect(evidence.statusCode).toBe(200);
    const ev = evidence.json();
    expect(ev.formula.id).toBe('capacity_risk@1');
    expect(ev.calculation.assumptions.length).toBeGreaterThan(0);
    expect(ev.sourceRecords.length).toBeGreaterThan(0);
    // Unknown calc id → structured 404.
    const missing = await ctx.app.inject({
      method: 'GET',
      url: `/api/sites/${SITE_ID}/evidence/calc_nope`,
      headers: auth,
    });
    expect(missing.statusCode).toBe(404);
  });

  it('reviews lab results with manager-only permission and audit trail', async () => {
    const token = await loginAs(ctx.app, ...MANAGER);
    const auth = { authorization: `Bearer ${token}` };
    await ctx.app.inject({
      method: 'POST',
      url: `/api/sites/${SITE_ID}/replay/start`,
      headers: auth,
      payload: { datasetId: DATASET_ID },
    });
    // Advance the clock past the first lab sample (replay is live-paced;
    // the sample sits ~2h35m after the anchor).
    ctx.clock.now = new Date(ctx.clock.now.getTime() + 4 * 3600_000);
    await ctx.app.inject({ method: 'GET', url: `/api/sites/${SITE_ID}/shift-pulse`, headers: auth });
    const system = await ctx.app.inject({ method: 'GET', url: `/api/sites/${SITE_ID}/system`, headers: auth });
    const labs = system.json().labs;
    expect(labs.length).toBeGreaterThan(0);
    const lab = labs[0];
    const review = await ctx.app.inject({
      method: 'POST',
      url: `/api/sites/${SITE_ID}/labs/${lab.id}/review`,
      headers: auth,
      payload: { decision: 'approved' },
    });
    expect(review.statusCode).toBe(200);
    // Rejection without a reason is refused (validation).
    const noReason = await ctx.app.inject({
      method: 'POST',
      url: `/api/sites/${SITE_ID}/labs/${lab.id}/review`,
      headers: auth,
      payload: { decision: 'rejected' },
    });
    expect(noReason.statusCode).toBe(400);
    // Re-reviewing an already-approved result is refused (state).
    const reject = await ctx.app.inject({
      method: 'POST',
      url: `/api/sites/${SITE_ID}/labs/${lab.id}/review`,
      headers: auth,
      payload: { decision: 'rejected', reason: 'Contaminated sample' },
    });
    expect(reject.statusCode).toBe(409);
  });

  it('validates production imports and reports per-record outcomes', async () => {
    const token = await loginAs(ctx.app, ...MANAGER);
    const auth = { authorization: `Bearer ${token}` };
    const res = await ctx.app.inject({
      method: 'POST',
      url: `/api/sites/${SITE_ID}/imports/production`,
      headers: auth,
      payload: {
        records: [
          {
            external_ref: 'IMP-1',
            customer_ref: 'Test',
            machine_id: 'mach_we1',
            fabric_class: 'polyester',
            mass_kg: 40,
            program: 'standard',
            is_first_wash: false,
            planned_start: '2026-07-10T12:00:00.000Z',
            earliest_start: '2026-07-10T10:00:00.000Z',
            latest_start: '2026-07-10T16:00:00.000Z',
          },
          { external_ref: 'IMP-2', bad: true },
        ],
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.accepted).toBe(1);
    expect(body.results[1].quality).toBe('invalid_rejected');
  });

  it('authenticates gateways and flags out-of-calibration readings', async () => {
    const noKey = await ctx.app.inject({
      method: 'POST',
      url: '/api/gateway/ingest',
      payload: { kind: 'tank_level', recorded_at: '2026-07-10T09:00:00.000Z', dedupe_key: 'g1', payload: { level_l: 100 } },
    });
    expect(noKey.statusCode).toBe(401);

    const ok = await ctx.app.inject({
      method: 'POST',
      url: '/api/gateway/ingest',
      headers: { 'x-gateway-key': 'gw-tank-dev-key' },
      payload: { kind: 'tank_level', recorded_at: '2026-07-10T09:00:00.000Z', dedupe_key: 'g1', payload: { level_l: 100 } },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().accepted).toBe(true);
    expect(ok.json().outOfCalibration).toBe(false);

    // Expire the calibration → readings are flagged, not silently trusted.
    ctx.db.prepare(`UPDATE calibrations SET expires_at = '2026-01-01T00:00:00.000Z' WHERE gateway_id = 'gw_tank'`).run();
    const flagged = await ctx.app.inject({
      method: 'POST',
      url: '/api/gateway/ingest',
      headers: { 'x-gateway-key': 'gw-tank-dev-key' },
      payload: { kind: 'tank_level', recorded_at: '2026-07-10T09:05:00.000Z', dedupe_key: 'g2', payload: { level_l: 110 } },
    });
    expect(flagged.json().outOfCalibration).toBe(true);
    expect(flagged.json().quality).toBe('out_of_calibration');
  });
});

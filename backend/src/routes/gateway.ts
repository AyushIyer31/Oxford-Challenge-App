import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { sha256 } from '../domain/ids.js';
import { ingestRecord } from '../services/ingest.js';

const ingestSchema = z.object({
  kind: z.enum(['tank_level', 'flow_reading']),
  recorded_at: z.string().datetime({ offset: true }),
  dedupe_key: z.string().min(1),
  payload: z.record(z.unknown()),
});

/**
 * The physical-hardware ingestion path. Each industrial gateway authenticates
 * with its own API key; readings from gateways with expired calibration are
 * accepted but flagged out_of_calibration so no downstream calculation
 * silently trusts them.
 */
export async function gatewayRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/gateway/ingest', async (req, reply) => {
    const key = req.headers['x-gateway-key'];
    if (typeof key !== 'string' || key.length === 0) {
      return reply.code(401).send({ error: 'unauthenticated', message: 'X-Gateway-Key header is required.' });
    }
    const gateway = app.db
      .prepare(`SELECT * FROM gateways WHERE api_key_hash = ?`)
      .get(sha256(key)) as Record<string, unknown> | undefined;
    if (!gateway) {
      return reply.code(401).send({ error: 'unauthenticated', message: 'Unknown gateway key.' });
    }

    const parsed = ingestSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'invalid_request',
        message: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
      });
    }

    const now = app.now();
    const calibration = app.db
      .prepare(`SELECT expires_at FROM calibrations WHERE gateway_id = ? ORDER BY expires_at DESC LIMIT 1`)
      .get(gateway.id) as { expires_at: string } | undefined;
    const outOfCalibration = !calibration || new Date(calibration.expires_at) < now;

    const result = ingestRecord(
      app.db,
      {
        siteId: gateway.site_id as string,
        source: 'sensor',
        gatewayId: gateway.id as string,
        kind: parsed.data.kind,
        payload: parsed.data.payload,
        recordedAt: parsed.data.recorded_at,
        dedupeKey: parsed.data.dedupe_key,
        qualityOverride: outOfCalibration ? 'out_of_calibration' : null,
      },
      now,
    );

    app.db
      .prepare(`UPDATE gateways SET last_seen_at = ?, status = 'online' WHERE id = ?`)
      .run(now.toISOString(), gateway.id);

    return { ...result, outOfCalibration };
  });
}

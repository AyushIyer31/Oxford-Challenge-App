/**
 * Seed the SymbioOS database: site topology, users, gateways, versioned
 * coefficients and formulas, and the registered pilot replay dataset.
 *
 * Deliberately does NOT create batches, telemetry, or lab results — all
 * operational data enters through the ingestion pipeline (live gateway posts
 * or pilot replay), so every record in the system has real provenance.
 *
 * Run: npm run seed        (from backend/)
 */
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, type DB } from './db.js';
import { newId, hashPassword, sha256 } from '../domain/ids.js';
import { COEFFICIENTS, FORMULAS } from '../engine/knowledge.js';
import { registerDataset } from '../services/replay.js';
import { SITE, MACHINES, GATEWAYS, USERS } from './seedData.js';

const here = dirname(fileURLToPath(import.meta.url));

export function seed(db: DB): void {
  const now = new Date().toISOString();

  db.prepare(
    `INSERT OR REPLACE INTO sites (id, name, timezone, treatment_throughput_l_min, treatment_capture_efficiency,
       capture_efficiency_evidence, holding_tank_capacity_l, holding_tank_low_l)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    SITE.id,
    SITE.name,
    SITE.timezone,
    SITE.treatmentThroughputLMin,
    SITE.treatmentCaptureEfficiency,
    SITE.captureEfficiencyEvidence,
    SITE.holdingTankCapacityL,
    SITE.holdingTankLowL,
  );

  for (const m of MACHINES) {
    db.prepare(
      `INSERT OR REPLACE INTO machines (id, site_id, name, capacity_kg, water_l_per_kg, status)
       VALUES (?, ?, ?, ?, ?, 'available')`,
    ).run(m.id, SITE.id, m.name, m.capacityKg, m.waterLPerKg);
  }

  for (const g of GATEWAYS) {
    db.prepare(
      `INSERT OR REPLACE INTO gateways (id, site_id, name, kind, api_key_hash, status)
       VALUES (?, ?, ?, ?, ?, 'unknown')`,
    ).run(g.id, SITE.id, g.name, g.kind, sha256(g.apiKey));
    // Calibration certificates for the pilot gateways (dev fixture).
    const existing = db.prepare(`SELECT id FROM calibrations WHERE gateway_id = ?`).get(g.id);
    if (!existing) {
      db.prepare(
        `INSERT INTO calibrations (id, gateway_id, performed_at, expires_at, performed_by, certificate_ref)
         VALUES (?, ?, ?, ?, 'Vendor commissioning engineer', ?)`,
      ).run(
        newId('cal'),
        g.id,
        '2026-06-01T09:00:00.000Z',
        '2027-06-01T09:00:00.000Z',
        `CAL-2026-${g.id}`,
      );
    }
  }

  for (const u of USERS) {
    const { hash, salt } = hashPassword(u.password);
    db.prepare(
      `INSERT OR REPLACE INTO users (id, name, email, role, password_hash, password_salt, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(u.id, u.name, u.email, u.role, hash, salt, now);
  }

  for (const c of COEFFICIENTS) {
    db.prepare(
      `INSERT OR REPLACE INTO coefficients (id, family, key, version, value, low, high, unit, evidence, citation, effective_from)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(c.id, c.family, c.key, c.version, c.value, c.low, c.high, c.unit, c.evidence, c.citation, '2026-01-01T00:00:00.000Z');
  }

  for (const f of FORMULAS) {
    db.prepare(
      `INSERT OR REPLACE INTO formulas (id, name, version, description, definition) VALUES (?, ?, ?, ?, ?)`,
    ).run(f.id, f.name, f.version, f.description, f.definition);
  }

  registerDataset(db, join(here, '..', '..', 'data', 'pilot-dataset-v1.json'));
}

// CLI entry
if (process.argv[1] && process.argv[1].endsWith('seed.ts')) {
  const db = openDb();
  seed(db);
  console.log('Seed complete: site, machines, gateways, users, coefficients, formulas, replay dataset registered.');
  console.log('Users: manager@symbioos.dev / symbio-manager · operator@symbioos.dev / symbio-operator · viewer@symbioos.dev / symbio-viewer');
}

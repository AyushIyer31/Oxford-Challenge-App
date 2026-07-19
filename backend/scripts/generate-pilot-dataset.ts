/**
 * Pilot dataset generator.
 *
 * Produces backend/data/pilot-dataset-v1.json: one documented production day
 * at the reference pilot site, with telemetry traces simulated from the same
 * program-profile physics the live engine uses.
 *
 * HONESTY: this dataset is CONSTRUCTED. It is a demonstration dataset whose
 * production plan is modelled on a mid-size UK commercial laundry and whose
 * sensor traces are simulated from documented assumptions — it is not field
 * data. The dataset's `origin` field says exactly that, and the app labels
 * every replayed value as replay-sourced. A physical pilot campaign replaces
 * this file with real gateway exports in the same format.
 *
 * Run: npx tsx scripts/generate-pilot-dataset.ts
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROGRAM_PROFILES, COEFFICIENTS } from '../src/engine/knowledge.js';
import { SITE, MACHINES } from '../src/db/seedData.js';

const here = dirname(fileURLToPath(import.meta.url));
const DAY = '2026-06-18';
const at = (hhmm: string) => `${DAY}T${hhmm}:00.000Z`;

/** Deterministic PRNG so the dataset is reproducible. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20260618);

interface PlanBatch {
  ref: string;
  customer: string;
  machine: string;
  fabric: string;
  massKg: number;
  program: keyof typeof PROGRAM_PROFILES;
  firstWash?: boolean;
  start: string; // HH:MM
  earliest: string;
  latest: string;
}

// One realistic day: early hotel bulk, a mid-morning synthetic cluster that
// overruns treatment capacity, pinned healthcare thermal loads, lighter afternoon.
const PLAN: PlanBatch[] = [
  // Washer-extractor 1
  { ref: 'B-1801', customer: "St Aldate's Hotel — bed linen", machine: 'mach_we1', fabric: 'poly_cotton', massKg: 58, program: 'standard', start: '05:30', earliest: '05:00', latest: '08:00' },
  { ref: 'B-1802', customer: "St Aldate's Hotel — towels", machine: 'mach_we1', fabric: 'cotton', massKg: 55, program: 'heavy_soil', start: '07:15', earliest: '06:00', latest: '09:30' },
  { ref: 'B-1803', customer: 'Iffley Sports Centre — gym towels', machine: 'mach_we1', fabric: 'microfibre_synthetic', massKg: 60, program: 'heavy_soil', start: '08:45', earliest: '07:30', latest: '15:30' },
  { ref: 'B-1804', customer: 'Quod Restaurant — table linen', machine: 'mach_we1', fabric: 'poly_cotton', massKg: 55, program: 'standard', start: '10:15', earliest: '09:00', latest: '16:00' },
  { ref: 'B-1805', customer: "St Aldate's Hotel — bed linen", machine: 'mach_we1', fabric: 'poly_cotton', massKg: 60, program: 'standard', start: '14:30', earliest: '11:00', latest: '17:00' },
  { ref: 'B-1806', customer: 'Rousham Spa — robes', machine: 'mach_we1', fabric: 'polyester', massKg: 45, program: 'delicate', start: '16:45', earliest: '13:00', latest: '18:00' },

  // Washer-extractor 2
  { ref: 'B-1807', customer: 'John Radcliffe — ward linen', machine: 'mach_we2', fabric: 'poly_cotton', massKg: 55, program: 'thermal_disinfect', start: '05:30', earliest: '05:15', latest: '05:45' },
  { ref: 'B-1808', customer: "St Aldate's Hotel — duvet covers", machine: 'mach_we2', fabric: 'polyester', massKg: 50, program: 'standard', start: '07:10', earliest: '06:30', latest: '10:00' },
  { ref: 'B-1809', customer: 'Oxford RFC — training kit', machine: 'mach_we2', fabric: 'polyester', massKg: 60, program: 'heavy_soil', start: '09:00', earliest: '08:00', latest: '15:00' },
  { ref: 'B-1810', customer: 'John Radcliffe — scrubs', machine: 'mach_we2', fabric: 'poly_cotton', massKg: 50, program: 'thermal_disinfect', start: '11:00', earliest: '10:45', latest: '11:15' },
  { ref: 'B-1811', customer: "St Aldate's Hotel — towels", machine: 'mach_we2', fabric: 'cotton', massKg: 58, program: 'heavy_soil', start: '15:30', earliest: '12:00', latest: '17:00' },
  { ref: 'B-1812', customer: 'Quod Restaurant — napkins', machine: 'mach_we2', fabric: 'poly_cotton', massKg: 40, program: 'standard', start: '17:30', earliest: '14:30', latest: '18:30' },

  // Washer-extractor 3
  { ref: 'B-1813', customer: "St Aldate's Hotel — sheets", machine: 'mach_we3', fabric: 'poly_cotton', massKg: 60, program: 'standard', start: '06:45', earliest: '05:30', latest: '08:30' },
  { ref: 'B-1814', customer: 'Blenheim Events — new uniform stock', machine: 'mach_we3', fabric: 'polyester', massKg: 48, program: 'standard', firstWash: true, start: '08:30', earliest: '07:00', latest: '15:00' },
  { ref: 'B-1815', customer: 'Iffley Sports Centre — microfibre cloths', machine: 'mach_we3', fabric: 'microfibre_synthetic', massKg: 55, program: 'heavy_soil', start: '09:40', earliest: '08:30', latest: '16:00' },
  { ref: 'B-1816', customer: "St Aldate's Hotel — pool towels", machine: 'mach_we3', fabric: 'cotton', massKg: 55, program: 'heavy_soil', start: '13:30', earliest: '10:30', latest: '16:30' },
  { ref: 'B-1817', customer: 'Rousham Spa — fleece blankets', machine: 'mach_we3', fabric: 'acrylic_blend', massKg: 35, program: 'delicate', start: '15:45', earliest: '13:00', latest: '17:30' },
  { ref: 'B-1818', customer: 'Quod Restaurant — kitchen cloths', machine: 'mach_we3', fabric: 'microfibre_synthetic', massKg: 25, program: 'heavy_soil', start: '18:00', earliest: '15:30', latest: '19:00' },

  // Tunnel washer
  { ref: 'B-1819', customer: 'Consortium hotels — bulk linen', machine: 'mach_tun1', fabric: 'poly_cotton', massKg: 115, program: 'standard', start: '05:00', earliest: '05:00', latest: '07:00' },
  { ref: 'B-1820', customer: 'Consortium hotels — bulk linen', machine: 'mach_tun1', fabric: 'poly_cotton', massKg: 120, program: 'standard', start: '08:40', earliest: '06:30', latest: '11:30' },
  { ref: 'B-1821', customer: 'Consortium hotels — mixed synthetics', machine: 'mach_tun1', fabric: 'polyester', massKg: 120, program: 'standard', start: '09:55', earliest: '08:00', latest: '16:00' },
  { ref: 'B-1822', customer: 'John Radcliffe — bulk ward linen', machine: 'mach_tun1', fabric: 'poly_cotton', massKg: 118, program: 'thermal_disinfect', start: '11:30', earliest: '11:15', latest: '11:45' },
  { ref: 'B-1823', customer: 'Consortium hotels — bulk linen', machine: 'mach_tun1', fabric: 'poly_cotton', massKg: 112, program: 'standard', start: '15:00', earliest: '12:30', latest: '17:30' },
  { ref: 'B-1824', customer: 'Iffley Sports Centre — bulk gym towels', machine: 'mach_tun1', fabric: 'microfibre_synthetic', massKg: 95, program: 'heavy_soil', start: '17:15', earliest: '15:00', latest: '19:00' },
];

const machineWater = new Map(MACHINES.map((m) => [m.id, m.waterLPerKg]));
const shedByFabric = new Map(
  COEFFICIENTS.filter((c) => c.family === 'shedding_rate').map((c) => [c.key, c.value]),
);
const modByProgram = new Map(
  COEFFICIENTS.filter((c) => c.family === 'program_modifier').map((c) => [c.key, c.value]),
);
const firstWashMult = COEFFICIENTS.find((c) => c.family === 'first_wash_multiplier')!.value;

// ---------------------------------------------------------------- simulation
interface Drain {
  atMin: number; // minutes from 00:00
  waterL: number;
  fibreMg: number;
}

const drains: Drain[] = [];
for (const b of PLAN) {
  const profile = PROGRAM_PROFILES[b.program]!;
  const water = b.massKg * (machineWater.get(b.machine) ?? 10);
  const fibre =
    b.massKg *
    (shedByFabric.get(b.fabric) ?? 0) *
    (modByProgram.get(b.program) ?? 1) *
    (b.firstWash ? firstWashMult : 1);
  const [h, m] = b.start.split(':').map(Number);
  const startMin = h! * 60 + m!;
  for (const d of profile.drains) {
    drains.push({
      atMin: Math.round(startMin + profile.durationMin * d.atFraction),
      waterL: water * d.waterShare,
      fibreMg: fibre * d.fibreShare,
    });
  }
}

// Minute-resolution tank simulation, 05:00 → 21:00.
const SIM_START = 5 * 60;
const SIM_END = 21 * 60;
let level = SITE.holdingTankLowL;
const levelByMin = new Map<number, number>();
const flowByMin = new Map<number, number>();
const concByMin = new Map<number, number>();
let fibreInTank = 0;
let bypassTotal = 0;
let maxLevel = 0;
let maxLevelMin = 0;

for (let t = SIM_START; t < SIM_END; t++) {
  const due = drains.filter((d) => d.atMin === t);
  const inWater = due.reduce((s, d) => s + d.waterL, 0);
  const inFibre = due.reduce((s, d) => s + d.fibreMg, 0);
  level += inWater;
  fibreInTank += inFibre;
  const treated = Math.min(SITE.treatmentThroughputLMin, level);
  const conc = level > 0 ? fibreInTank / level : 0;
  fibreInTank -= conc * treated;
  level -= treated;
  if (level > SITE.holdingTankCapacityL) {
    bypassTotal += level - SITE.holdingTankCapacityL;
    fibreInTank -= conc * (level - SITE.holdingTankCapacityL);
    level = SITE.holdingTankCapacityL;
  }
  if (level > maxLevel) {
    maxLevel = level;
    maxLevelMin = t;
  }
  levelByMin.set(t, level);
  flowByMin.set(t, treated);
  concByMin.set(t, conc);
}

const fmt = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
console.log(`max tank level ${Math.round(maxLevel)} L at ${fmt(maxLevelMin)} (capacity ${SITE.holdingTankCapacityL} L)`);
console.log(`total simulated bypass ${Math.round(bypassTotal)} L`);
for (let t = SIM_START; t < SIM_END; t += 30) {
  const lv = Math.round(levelByMin.get(t) ?? 0);
  console.log(`${fmt(t)}  ${String(lv).padStart(5)} L  ${'#'.repeat(Math.round(lv / 60))}`);
}

// ------------------------------------------------------------------- events
interface Event {
  at: string;
  kind: string;
  gateway?: string;
  dedupeKey?: string;
  payload: Record<string, unknown>;
}
const events: Event[] = [];

// 1. Production plan import at 05:00 (as the plant's PMS export would arrive).
for (const b of PLAN) {
  events.push({
    at: at('05:00'),
    kind: 'production_batch',
    dedupeKey: b.ref,
    payload: {
      external_ref: b.ref,
      customer_ref: b.customer,
      machine_id: b.machine,
      fabric_class: b.fabric,
      mass_kg: b.massKg,
      program: b.program,
      is_first_wash: Boolean(b.firstWash),
      planned_start: at(b.start),
      earliest_start: at(b.earliest),
      latest_start: at(b.latest),
    },
  });
}

// 2. Telemetry every 5 minutes (simulated traces, ±1% sensor noise, documented).
for (let t = SIM_START; t < SIM_END; t += 5) {
  const ts = `${DAY}T${fmt(t)}:00.000Z`;
  const lv = levelByMin.get(t) ?? 0;
  const fl = flowByMin.get(t) ?? 0;
  events.push({
    at: ts,
    kind: 'tank_level',
    gateway: 'gw_tank',
    dedupeKey: `tank-${fmt(t)}`,
    payload: { level_l: Math.round(lv * (1 + (rand() - 0.5) * 0.02) * 10) / 10 },
  });
  events.push({
    at: ts,
    kind: 'flow_reading',
    gateway: 'gw_flow',
    dedupeKey: `flow-${fmt(t)}`,
    payload: { flow_l_min: Math.round(fl * (1 + (rand() - 0.5) * 0.02) * 100) / 100 },
  });
}

// 3. Two influent/effluent lab sample pairs; effluent applies the assumed
//    capture efficiency (that assumption is exactly what a real pilot verifies).
for (const sampleMin of [10 * 60 + 5, 13 * 60 + 30]) {
  const conc = concByMin.get(sampleMin) ?? 0; // mg per L
  const influent = Math.round(conc * 100) / 100;
  const effluent = Math.round(influent * (1 - SITE.treatmentCaptureEfficiency) * 100) / 100;
  const ts = `${DAY}T${fmt(sampleMin)}:00.000Z`;
  events.push({
    at: ts,
    kind: 'lab_filter_mass',
    dedupeKey: `lab-inf-${fmt(sampleMin)}`,
    payload: { sample_point: 'influent', sampled_at: ts, analyte: 'microfibre_mass', value: influent, unit: 'mg/L', method: 'Gravimetric filtration, 1.2 µm glass-fibre filter (constructed sample)' },
  });
  events.push({
    at: ts,
    kind: 'lab_filter_mass',
    dedupeKey: `lab-eff-${fmt(sampleMin)}`,
    payload: { sample_point: 'effluent', sampled_at: ts, analyte: 'microfibre_mass', value: effluent, unit: 'mg/L', method: 'Gravimetric filtration, 1.2 µm glass-fibre filter (constructed sample)' },
  });
}

events.sort((a, b) => a.at.localeCompare(b.at) || a.kind.localeCompare(b.kind));

const dataset = {
  id: 'pilot-cherwell-2026-06-18-v1',
  name: 'Cherwell pilot day — 18 June 2026 (constructed demonstration dataset)',
  description:
    'One production day at the reference pilot site: 24 wash batches across four machines, 5-minute tank and flow telemetry, and two influent/effluent lab sample pairs. The mid-morning synthetic cluster overruns SymbioMembrane treatment capacity without intervention.',
  origin:
    'CONSTRUCTED DATASET — not field data. Production plan modelled on a mid-size UK commercial laundry (~1.5 t/day). Fibre burdens derive from literature shedding coefficients (De Falco 2019; Napper & Thompson 2016; Sillanpää & Sainio 2017). Telemetry traces are simulated from the documented wash-program hydraulic profiles with ±1% sensor noise (deterministic seed 20260618). Lab values apply the vendor-claimed 90% capture efficiency, which remains an assumption until pilot verification. Generated by backend/scripts/generate-pilot-dataset.ts; a physical pilot replaces this file with real gateway exports in the same format.',
  datasetStart: at('05:00'),
  datasetEnd: at('21:00'),
  defaultAnchor: at('07:30'),
  events,
};

const out = join(here, '..', 'data', 'pilot-dataset-v1.json');
writeFileSync(out, JSON.stringify(dataset, null, 2));
console.log(`wrote ${out} (${events.length} events)`);

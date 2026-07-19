/**
 * SymbioOS domain types.
 *
 * The central contract of the system is that no number reaches the mobile
 * client without provenance. Every value the UI can render is a
 * `SourcedValue`, which carries its evidence level, the basis it came from,
 * the records and calculation that produced it, and its engineering range.
 */

/** How trustworthy a value is, in increasing order of validation. */
export type EvidenceLevel =
  | 'measured' // read from a sensor / gateway / imported production record
  | 'verified' // measured AND cross-checked (e.g. approved lab result)
  | 'estimated' // computed by a versioned deterministic calculation
  | 'assumed' // engineering assumption or literature coefficient
  | 'unavailable'; // required inputs missing — never substituted

/** Where a value physically originated. */
export type SourceBasis =
  | 'sensor' // industrial gateway / flow meter / pressure sensor
  | 'import' // imported production management records
  | 'manual' // authorized manual entry
  | 'lab' // approved laboratory result
  | 'calculation' // versioned deterministic calculation
  | 'literature' // published-study coefficient
  | 'replay'; // historical pilot-dataset replay record

export interface EngineeringRange {
  low: number;
  high: number;
}

/**
 * A number the mobile client is allowed to display.
 * `value` is null when evidence is 'unavailable' — the API never invents data.
 */
export interface SourcedValue {
  value: number | null;
  unit: string;
  evidence: EvidenceLevel;
  basis: SourceBasis | null;
  range: EngineeringRange | null;
  /** id in `calculations` when basis === 'calculation' */
  calculationId: string | null;
  /** raw evidence record ids this value traces back to */
  sourceRecordIds: string[];
  /** ISO timestamp the value was produced / observed */
  asOf: string | null;
  /** true when the value is older than its freshness budget */
  stale: boolean;
  /** present only when evidence === 'unavailable': what is missing and why */
  missing?: { reason: string; requiredInputs: string[] };
}

export type Role = 'manager' | 'operator' | 'viewer';

export interface User {
  id: string;
  name: string;
  role: Role;
  email: string;
}

export type FabricClass =
  | 'polyester'
  | 'poly_cotton'
  | 'cotton'
  | 'microfibre_synthetic'
  | 'acrylic_blend';

export type WashProgram = 'heavy_soil' | 'standard' | 'delicate' | 'thermal_disinfect';

export type BatchStatus =
  | 'scheduled'
  | 'running'
  | 'draining'
  | 'completed'
  | 'held'
  | 'cancelled';

export interface Batch {
  id: string;
  siteId: string;
  machineId: string;
  customerRef: string; // e.g. "St. Aldate's Hotel — bed linen"
  fabricClass: FabricClass;
  massKg: number;
  program: WashProgram;
  isFirstWash: boolean; // new textiles shed far more on first wash
  plannedStart: string; // ISO
  earliestStart: string; // constraint window
  latestStart: string; // constraint window (delivery deadline driven)
  status: BatchStatus;
  sourceRecordId: string; // raw evidence record this batch was imported from
}

export type OptimizerStatus = 'optimal' | 'improved' | 'infeasible' | 'failed';

export interface ScheduleMove {
  batchId: string;
  fromStart: string;
  toStart: string;
  machineId: string;
  reasonCode: 'flatten_peak' | 'respect_deadline' | 'machine_conflict';
}

export type RecommendationStatus =
  | 'proposed'
  | 'approved'
  | 'applied'
  | 'dismissed'
  | 'superseded'
  | 'infeasible';

export type DataQualityFlag =
  | 'ok'
  | 'stale'
  | 'partial'
  | 'duplicate_discarded'
  | 'out_of_calibration'
  | 'gateway_offline'
  | 'invalid_rejected';

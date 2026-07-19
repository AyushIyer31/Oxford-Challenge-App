/** Mirrors of the backend response shapes. Keep in sync with backend/src. */

export type EvidenceLevel = 'measured' | 'verified' | 'estimated' | 'assumed' | 'unavailable';

export interface SourcedValue {
  value: number | null;
  unit: string;
  evidence: EvidenceLevel;
  basis: string | null;
  range: { low: number; high: number } | null;
  calculationId: string | null;
  sourceRecordIds: string[];
  asOf: string | null;
  stale: boolean;
  missing?: { reason: string; requiredInputs: string[] };
}

export type BucketRisk = 'ok' | 'elevated' | 'critical' | 'bypass';

export interface ForecastBucket {
  start: string;
  end: string;
  inflowWaterL: number;
  inflowFibreMg: number;
  inflowFibreLow: number;
  inflowFibreHigh: number;
  projectedTankL: number;
  headroomPct: number;
  treatedL: number;
  bypassL: number;
  bypassFibreMg: number;
  risk: BucketRisk;
  contributingBatchIds: string[];
}

export interface PeakWindow {
  windowStart: string;
  windowEnd: string;
  maxProjectedTankL: number;
  bypassL: number;
  bypassFibreMg: number;
  driverBatchIds: string[];
}

export interface Forecast {
  siteId: string;
  generatedAt: string;
  horizonStart: string;
  horizonEnd: string;
  buckets: ForecastBucket[];
  tankLevelNow: SourcedValue;
  tankCapacityL: number;
  treatmentThroughputLMin: SourcedValue;
  peak: PeakWindow | null;
  totals: {
    predictedFibreMg: SourcedValue;
    inflowWaterL: number;
    bypassL: number;
    bypassFibreMg: number;
  };
  calculationId: string;
  quality: string[];
  batchBurdens: Record<string, SourcedValue>;
}

export interface ApiBatch {
  id: string;
  customerRef: string;
  machineId: string;
  machineName: string;
  fabricClass: string;
  massKg: number;
  program: string;
  programDurationMin: number;
  isFirstWash: boolean;
  plannedStart: string;
  earliestStart: string;
  latestStart: string;
  status: string;
  burden: SourcedValue | null;
  drainEvents: { at: string; waterL: number; fibreShare: number }[];
  sourceRecordId: string;
  replay: boolean;
  originalPlannedStart: string | null;
}

export interface ScheduleMove {
  batchId: string;
  fromStart: string;
  toStart: string;
  machineId: string;
  reasonCode: string;
}

export interface ApiRecommendation {
  id: string;
  createdAt: string;
  status: string;
  title: string;
  peakWindowStart: string;
  peakWindowEnd: string;
  driverBatchIds: string[];
  riskCalculationId: string;
  proposedMoves: ScheduleMove[];
  rationale: string;
  expectedPeakReductionPct: number | null;
  optimizerRunId: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
}

export interface ReplayContext {
  sessionId: string;
  status: string;
  speed: number;
  startedAt: string;
  anchorDatasetTime: string;
  divergedAtDatasetTime: string | null;
  divergenceNote: string | null;
  dataset: {
    id: string;
    name: string;
    origin: string;
    datasetStart: string;
    datasetEnd: string;
    eventCount: number;
    checksum: string;
  } | null;
  progress: number | null;
}

export interface ShiftPulseResponse {
  serverTime: string;
  site: {
    id: string;
    name: string;
    timezone: string;
    tankCapacityL: number;
    treatmentThroughputLMin: number;
    captureEfficiency: number;
    captureEfficiencyEvidence: EvidenceLevel;
  };
  replay: ReplayContext | null;
  forecast: Forecast;
  recommendation: ApiRecommendation | null;
  batches: ApiBatch[];
  durationMs: number;
}

export interface OptimizerRunResult {
  runId: string | null;
  status: 'optimal' | 'improved' | 'infeasible' | 'failed';
  objectiveBefore: number;
  objectiveAfter: number;
  moves: ScheduleMove[];
  infeasibleReasons: string[];
  durationMs: number;
  constraints: Record<string, unknown>;
}

export interface ApproveResponse {
  applied: boolean;
  optimizerRun: OptimizerRunResult;
  forecast: Forecast;
  recommendation: ApiRecommendation | null;
  durationMs: number;
}

export interface LedgerEntry {
  seq: number;
  id: string;
  at: string;
  actorName: string;
  action: string;
  subjectKind: string;
  subjectId: string;
  detail: Record<string, unknown>;
  hash: string;
}

export interface LedgerResponse {
  chain: { intact: boolean; brokenAtSeq: number | null; entries: number };
  entries: LedgerEntry[];
}

export interface GatewayInfo {
  id: string;
  name: string;
  kind: string;
  lastSeenAt: string | null;
  status: 'online' | 'offline';
  calibration: { performedAt: string; expiresAt: string; certificateRef: string; expired: boolean } | null;
}

export interface LabResult {
  id: string;
  samplePoint: 'influent' | 'effluent';
  sampledAt: string;
  analyte: string;
  value: number;
  unit: string;
  method: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewedBy: string | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
  rawRecordId: string;
}

export interface SystemResponse {
  serverTime: string;
  gateways: GatewayInfo[];
  labs: LabResult[];
  recordCounts: { source: string; kind: string; quality: string; n: number }[];
  replay: ReplayContext | null;
  availableDatasets: {
    id: string;
    name: string;
    description: string;
    origin: string;
    datasetStart: string;
    datasetEnd: string;
    eventCount: number;
    checksum: string;
  }[];
}

export interface EvidenceResponse {
  calculation: {
    id: string;
    subjectKind: string;
    subjectId: string;
    formulaId: string;
    inputs: Record<string, unknown>;
    assumptions: string[];
    value: number | null;
    low: number | null;
    high: number | null;
    unit: string;
    evidence: EvidenceLevel;
    quality: string;
    missingReason: string | null;
    computedAt: string;
  };
  formula: { id: string; name: string; version: number; description: string; definition: string };
  coefficients: {
    id: string;
    family: string;
    key: string;
    version: number;
    value: number;
    low: number;
    high: number;
    unit: string;
    evidence: EvidenceLevel;
    citation: string;
  }[];
  sourceRecords: {
    id: string;
    source: string;
    kind: string;
    recorded_at: string;
    received_at: string;
    original_timestamp: string | null;
    replay_dataset_id: string | null;
    quality: string;
    quality_note: string | null;
    payload: string;
  }[];
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: 'manager' | 'operator' | 'viewer';
}

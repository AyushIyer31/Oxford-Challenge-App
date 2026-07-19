-- SymbioOS schema.
-- Raw evidence tables are append-only (enforced by triggers below).
-- Derived tables always reference the raw records and versions that produced them.

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------- identity
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  role          TEXT NOT NULL CHECK (role IN ('manager','operator','viewer')),
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

-- ---------------------------------------------------------------- topology
CREATE TABLE IF NOT EXISTS sites (
  id        TEXT PRIMARY KEY,
  name      TEXT NOT NULL,
  timezone  TEXT NOT NULL,
  -- SymbioMembrane treatment train
  treatment_throughput_l_min REAL NOT NULL,   -- hydraulic capacity of membrane skid
  treatment_capture_efficiency REAL NOT NULL, -- validated capture fraction (0..1)
  capture_efficiency_evidence TEXT NOT NULL CHECK (capture_efficiency_evidence IN ('measured','verified','estimated','assumed','unavailable')),
  holding_tank_capacity_l REAL NOT NULL,
  holding_tank_low_l REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS machines (
  id        TEXT PRIMARY KEY,
  site_id   TEXT NOT NULL REFERENCES sites(id),
  name      TEXT NOT NULL,
  capacity_kg REAL NOT NULL,
  water_l_per_kg REAL NOT NULL,   -- rated water use per kg load
  status    TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available','maintenance','offline'))
);

CREATE TABLE IF NOT EXISTS gateways (
  id            TEXT PRIMARY KEY,
  site_id       TEXT NOT NULL REFERENCES sites(id),
  name          TEXT NOT NULL,
  kind          TEXT NOT NULL,                -- 'flow_meter' | 'tank_level' | 'plc_bridge'
  api_key_hash  TEXT NOT NULL,
  last_seen_at  TEXT,
  status        TEXT NOT NULL DEFAULT 'unknown' CHECK (status IN ('online','degraded','offline','unknown'))
);

CREATE TABLE IF NOT EXISTS calibrations (
  id          TEXT PRIMARY KEY,
  gateway_id  TEXT NOT NULL REFERENCES gateways(id),
  performed_at TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  performed_by TEXT NOT NULL,
  certificate_ref TEXT
);

-- ---------------------------------------------------- raw evidence (append-only)
CREATE TABLE IF NOT EXISTS raw_records (
  id          TEXT PRIMARY KEY,
  site_id     TEXT NOT NULL REFERENCES sites(id),
  source      TEXT NOT NULL CHECK (source IN ('sensor','import','manual','lab','replay')),
  gateway_id  TEXT REFERENCES gateways(id),
  kind        TEXT NOT NULL,        -- 'production_batch' | 'flow_reading' | 'tank_level' | 'lab_filter_mass' | ...
  payload     TEXT NOT NULL,        -- JSON, exactly as received
  recorded_at TEXT NOT NULL,        -- when the observation happened (original timestamp for replay)
  received_at TEXT NOT NULL,        -- when SymbioOS ingested it
  original_timestamp TEXT,          -- replay only: timestamp in the source pilot dataset
  replay_dataset_id TEXT,
  dedupe_key  TEXT,                 -- idempotency key from source system
  quality     TEXT NOT NULL DEFAULT 'ok'
              CHECK (quality IN ('ok','stale','partial','duplicate_discarded','out_of_calibration','gateway_offline','invalid_rejected')),
  quality_note TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_raw_dedupe ON raw_records(site_id, kind, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_raw_kind_time ON raw_records(site_id, kind, recorded_at);

-- Append-only enforcement: raw evidence can never be updated or deleted.
CREATE TRIGGER IF NOT EXISTS raw_records_no_update
BEFORE UPDATE ON raw_records
BEGIN SELECT RAISE(ABORT, 'raw_records is append-only'); END;
CREATE TRIGGER IF NOT EXISTS raw_records_no_delete
BEFORE DELETE ON raw_records
BEGIN SELECT RAISE(ABORT, 'raw_records is append-only'); END;

-- ------------------------------------------------------- versioned knowledge
CREATE TABLE IF NOT EXISTS coefficients (
  id            TEXT PRIMARY KEY,      -- e.g. 'shed.polyester@2'
  family        TEXT NOT NULL,         -- 'shedding_rate' | 'program_modifier' | 'first_wash_multiplier'
  key           TEXT NOT NULL,         -- 'polyester', 'heavy_soil', ...
  version       INTEGER NOT NULL,
  value         REAL NOT NULL,
  low           REAL NOT NULL,
  high          REAL NOT NULL,
  unit          TEXT NOT NULL,
  evidence      TEXT NOT NULL CHECK (evidence IN ('measured','verified','estimated','assumed','unavailable')),
  citation      TEXT NOT NULL,         -- published source or documented engineering assumption
  effective_from TEXT NOT NULL,
  superseded_by TEXT,
  UNIQUE(family, key, version)
);

CREATE TABLE IF NOT EXISTS formulas (
  id          TEXT PRIMARY KEY,        -- e.g. 'batch_burden@1'
  name        TEXT NOT NULL,
  version     INTEGER NOT NULL,
  description TEXT NOT NULL,
  definition  TEXT NOT NULL,           -- human-readable formula text
  UNIQUE(name, version)
);

-- ------------------------------------------------------------- calculations
CREATE TABLE IF NOT EXISTS calculations (
  id              TEXT PRIMARY KEY,
  site_id         TEXT NOT NULL REFERENCES sites(id),
  formula_id      TEXT NOT NULL REFERENCES formulas(id),
  subject_kind    TEXT NOT NULL,       -- 'batch_burden' | 'drain_forecast' | 'capacity_risk'
  subject_id      TEXT NOT NULL,       -- e.g. batch id or forecast bucket key
  inputs          TEXT NOT NULL,       -- JSON: named inputs with record ids and values
  coefficient_ids TEXT NOT NULL,       -- JSON array
  source_record_ids TEXT NOT NULL,     -- JSON array of raw_records ids
  assumptions     TEXT NOT NULL,       -- JSON array of strings
  value           REAL,
  low             REAL,
  high            REAL,
  unit            TEXT NOT NULL,
  evidence        TEXT NOT NULL CHECK (evidence IN ('measured','verified','estimated','assumed','unavailable')),
  quality         TEXT NOT NULL DEFAULT 'ok',
  missing_reason  TEXT,                -- set when evidence='unavailable'
  computed_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_calc_subject ON calculations(subject_kind, subject_id, computed_at);

-- ---------------------------------------------------------------- production
CREATE TABLE IF NOT EXISTS batches (
  id             TEXT PRIMARY KEY,
  site_id        TEXT NOT NULL REFERENCES sites(id),
  machine_id     TEXT NOT NULL REFERENCES machines(id),
  customer_ref   TEXT NOT NULL,
  fabric_class   TEXT NOT NULL CHECK (fabric_class IN ('polyester','poly_cotton','cotton','microfibre_synthetic','acrylic_blend')),
  mass_kg        REAL NOT NULL CHECK (mass_kg > 0),
  program        TEXT NOT NULL CHECK (program IN ('heavy_soil','standard','delicate','thermal_disinfect')),
  is_first_wash  INTEGER NOT NULL DEFAULT 0,
  planned_start  TEXT NOT NULL,
  earliest_start TEXT NOT NULL,
  latest_start   TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'scheduled'
                 CHECK (status IN ('scheduled','running','draining','completed','held','cancelled')),
  source_record_id TEXT NOT NULL REFERENCES raw_records(id),
  updated_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_batches_site_start ON batches(site_id, planned_start);

-- ------------------------------------------------------------ recommendations
CREATE TABLE IF NOT EXISTS recommendations (
  id             TEXT PRIMARY KEY,
  site_id        TEXT NOT NULL REFERENCES sites(id),
  created_at     TEXT NOT NULL,
  status         TEXT NOT NULL CHECK (status IN ('proposed','approved','applied','dismissed','superseded','infeasible')),
  title          TEXT NOT NULL,
  peak_window_start TEXT NOT NULL,
  peak_window_end   TEXT NOT NULL,
  driver_batch_ids  TEXT NOT NULL,      -- JSON array
  risk_calculation_id TEXT NOT NULL REFERENCES calculations(id),
  proposed_moves TEXT NOT NULL,         -- JSON array of ScheduleMove (pre-optimizer sketch)
  rationale      TEXT NOT NULL,
  expected_peak_reduction_pct REAL,
  optimizer_run_id TEXT,                -- filled once approved & optimized
  decided_by     TEXT REFERENCES users(id),
  decided_at     TEXT
);

CREATE TABLE IF NOT EXISTS optimizer_runs (
  id            TEXT PRIMARY KEY,
  site_id       TEXT NOT NULL REFERENCES sites(id),
  recommendation_id TEXT REFERENCES recommendations(id),
  requested_by  TEXT NOT NULL REFERENCES users(id),
  started_at    TEXT NOT NULL,
  finished_at   TEXT NOT NULL,
  duration_ms   INTEGER NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('optimal','improved','infeasible','failed')),
  objective_before REAL,               -- projected untreated bypass litres
  objective_after  REAL,
  constraints   TEXT NOT NULL,          -- JSON: the constraint set used
  moves         TEXT NOT NULL,          -- JSON array of accepted ScheduleMove
  infeasible_reasons TEXT,              -- JSON array of strings
  input_batch_snapshot TEXT NOT NULL    -- JSON: batch schedule the run started from
);

-- ------------------------------------------------------------- action ledger
-- Append-only, hash-chained audit trail of every operational decision.
CREATE TABLE IF NOT EXISTS action_ledger (
  seq         INTEGER PRIMARY KEY AUTOINCREMENT,
  id          TEXT NOT NULL UNIQUE,
  site_id     TEXT NOT NULL REFERENCES sites(id),
  at          TEXT NOT NULL,
  actor_id    TEXT REFERENCES users(id),
  actor_name  TEXT NOT NULL,
  action      TEXT NOT NULL,           -- 'recommendation.approved' | 'schedule.applied' | ...
  subject_kind TEXT NOT NULL,
  subject_id  TEXT NOT NULL,
  detail      TEXT NOT NULL,           -- JSON
  prev_hash   TEXT NOT NULL,
  hash        TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS ledger_no_update
BEFORE UPDATE ON action_ledger
BEGIN SELECT RAISE(ABORT, 'action_ledger is append-only'); END;
CREATE TRIGGER IF NOT EXISTS ledger_no_delete
BEFORE DELETE ON action_ledger
BEGIN SELECT RAISE(ABORT, 'action_ledger is append-only'); END;

-- ------------------------------------------------------------------- lab
CREATE TABLE IF NOT EXISTS lab_results (
  id            TEXT PRIMARY KEY,
  site_id       TEXT NOT NULL REFERENCES sites(id),
  raw_record_id TEXT NOT NULL REFERENCES raw_records(id),
  sample_point  TEXT NOT NULL,         -- 'influent' | 'effluent'
  sampled_at    TEXT NOT NULL,
  analyte       TEXT NOT NULL,         -- 'microfibre_mass'
  value         REAL NOT NULL,
  unit          TEXT NOT NULL,
  method        TEXT NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('pending','approved','rejected')),
  reviewed_by   TEXT REFERENCES users(id),
  reviewed_at   TEXT,
  rejection_reason TEXT
);

-- ------------------------------------------------------------------ replay
CREATE TABLE IF NOT EXISTS replay_datasets (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  description  TEXT NOT NULL,
  origin       TEXT NOT NULL,          -- provenance statement for the dataset
  dataset_start TEXT NOT NULL,
  dataset_end   TEXT NOT NULL,
  event_count  INTEGER NOT NULL,
  checksum     TEXT NOT NULL           -- sha256 of the dataset file, proves values unchanged
);

CREATE TABLE IF NOT EXISTS replay_sessions (
  id           TEXT PRIMARY KEY,
  dataset_id   TEXT NOT NULL REFERENCES replay_datasets(id),
  site_id      TEXT NOT NULL REFERENCES sites(id),
  started_by   TEXT NOT NULL REFERENCES users(id),
  started_at   TEXT NOT NULL,
  speed        REAL NOT NULL DEFAULT 1,
  anchor_dataset_time TEXT NOT NULL,   -- dataset timestamp mapped to started_at
  status       TEXT NOT NULL CHECK (status IN ('running','paused','completed','stopped')),
  cursor_index INTEGER NOT NULL DEFAULT 0,
  paused_at    TEXT,
  -- Set when an operator intervention changes the schedule: recorded pilot
  -- telemetry after this dataset timestamp no longer describes the intervened
  -- reality, so the replay stops emitting it rather than presenting it as live.
  diverged_at_dataset_time TEXT,
  divergence_note TEXT
);

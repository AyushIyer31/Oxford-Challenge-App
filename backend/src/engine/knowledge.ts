/**
 * Versioned engineering knowledge: shedding coefficients, program modifiers,
 * and wash-program hydraulic profiles.
 *
 * Every coefficient carries a citation and an honest evidence level.
 * Values here are literature-derived or documented engineering assumptions —
 * they are the inputs a physical pilot campaign would refine. Nothing in this
 * file is presented to the user as "measured".
 */

export interface CoefficientDef {
  id: string;
  family: 'shedding_rate' | 'program_modifier' | 'first_wash_multiplier';
  key: string;
  version: number;
  value: number;
  low: number;
  high: number;
  unit: string;
  evidence: 'assumed';
  citation: string;
}

export const COEFFICIENTS: CoefficientDef[] = [
  // --- fibre shedding per kg of textile washed (mass basis) ------------------
  {
    id: 'shed.polyester@1',
    family: 'shedding_rate',
    key: 'polyester',
    version: 1,
    value: 216,
    low: 124,
    high: 308,
    unit: 'mg/kg',
    evidence: 'assumed',
    citation:
      'De Falco et al. (2019), Scientific Reports 9:6633 — 124–308 mg microfibres released per kg of polyester fabric per wash; midpoint used pending pilot measurement.',
  },
  {
    id: 'shed.poly_cotton@1',
    family: 'shedding_rate',
    key: 'poly_cotton',
    version: 1,
    value: 60,
    low: 35,
    high: 90,
    unit: 'mg/kg',
    evidence: 'assumed',
    citation:
      'Scaled from Napper & Thompson (2016), Mar. Pollut. Bull. 112 — polyester-cotton blend shed ≈0.28× polyester by fibre count; applied to De Falco et al. (2019) mass basis.',
  },
  {
    id: 'shed.cotton@1',
    family: 'shedding_rate',
    key: 'cotton',
    version: 1,
    value: 15,
    low: 5,
    high: 30,
    unit: 'mg/kg',
    evidence: 'assumed',
    citation:
      'Engineering assumption: cellulosic fibres are excluded from microplastic burden; residual synthetic content (sewing threads, finishes) estimated at 5–30 mg/kg. To be validated in pilot.',
  },
  {
    id: 'shed.microfibre_synthetic@1',
    family: 'shedding_rate',
    key: 'microfibre_synthetic',
    version: 1,
    value: 320,
    low: 200,
    high: 450,
    unit: 'mg/kg',
    evidence: 'assumed',
    citation:
      'Engineering assumption informed by Almroth et al. (2018), Environ. Sci. Pollut. Res. 25 — dense microfibre/fleece constructions shed the most of tested fabrics.',
  },
  {
    id: 'shed.acrylic_blend@1',
    family: 'shedding_rate',
    key: 'acrylic_blend',
    version: 1,
    value: 318,
    low: 180,
    high: 450,
    unit: 'mg/kg',
    evidence: 'assumed',
    citation:
      'Napper & Thompson (2016) — acrylic shed ≈1.47× polyester by fibre count; ratio applied to De Falco et al. (2019) mass basis.',
  },

  // --- wash-program modifiers ------------------------------------------------
  {
    id: 'mod.heavy_soil@1',
    family: 'program_modifier',
    key: 'heavy_soil',
    version: 1,
    value: 1.25,
    low: 1.1,
    high: 1.4,
    unit: '×',
    evidence: 'assumed',
    citation:
      'Engineering assumption from Cotton et al. (2020), Dyes and Pigments 177 — higher temperature and agitation increase fibre release; heavy-soil industrial cycles run hotter and longer.',
  },
  {
    id: 'mod.standard@1',
    family: 'program_modifier',
    key: 'standard',
    version: 1,
    value: 1.0,
    low: 1.0,
    high: 1.0,
    unit: '×',
    evidence: 'assumed',
    citation: 'Reference cycle — shedding coefficients are defined against a standard 60 °C industrial cycle.',
  },
  {
    id: 'mod.delicate@1',
    family: 'program_modifier',
    key: 'delicate',
    version: 1,
    value: 0.85,
    low: 0.7,
    high: 0.95,
    unit: '×',
    evidence: 'assumed',
    citation:
      'Cotton et al. (2020) — cooler, lower-agitation cycles release fewer fibres; delicate programs assumed 5–30% below reference.',
  },
  {
    id: 'mod.thermal_disinfect@1',
    family: 'program_modifier',
    key: 'thermal_disinfect',
    version: 1,
    value: 1.35,
    low: 1.15,
    high: 1.55,
    unit: '×',
    evidence: 'assumed',
    citation:
      'Engineering assumption: 85–90 °C thermal disinfection cycles (healthcare linen) maximise thermal and mechanical stress; assumed 15–55% above reference.',
  },

  // --- first-wash multiplier ---------------------------------------------------
  {
    id: 'firstwash.default@1',
    family: 'first_wash_multiplier',
    key: 'default',
    version: 1,
    value: 2.8,
    low: 2.0,
    high: 4.0,
    unit: '×',
    evidence: 'assumed',
    citation:
      'Sillanpää & Sainio (2017), Environ. Sci. Pollut. Res. 24 — first washes of polyester released several-fold more fibres, stabilising after ~5 washes.',
  },
];

/**
 * Wash-program hydraulic profiles (versioned engineering assumptions).
 * `drains` describe when in the cycle water is discharged, what fraction of
 * total water each drain carries, and what fraction of the batch's fibre
 * release it carries (the main-wash drain carries most fibres).
 */
export interface ProgramProfile {
  program: string;
  version: 1;
  durationMin: number;
  drains: { atFraction: number; waterShare: number; fibreShare: number }[];
  assumption: string;
}

export const PROGRAM_PROFILES: Record<string, ProgramProfile> = {
  heavy_soil: {
    program: 'heavy_soil',
    version: 1,
    durationMin: 75,
    drains: [
      { atFraction: 0.45, waterShare: 0.4, fibreShare: 0.6 },
      { atFraction: 0.72, waterShare: 0.35, fibreShare: 0.25 },
      { atFraction: 0.95, waterShare: 0.25, fibreShare: 0.15 },
    ],
    assumption:
      'Heavy-soil profile v1: 75 min cycle, three discharges (main wash + two rinses); main-wash drain assumed to carry 60% of released fibres.',
  },
  standard: {
    program: 'standard',
    version: 1,
    durationMin: 60,
    drains: [
      { atFraction: 0.5, waterShare: 0.45, fibreShare: 0.65 },
      { atFraction: 0.8, waterShare: 0.3, fibreShare: 0.2 },
      { atFraction: 0.96, waterShare: 0.25, fibreShare: 0.15 },
    ],
    assumption:
      'Standard profile v1: 60 min cycle, three discharges; main-wash drain assumed to carry 65% of released fibres.',
  },
  delicate: {
    program: 'delicate',
    version: 1,
    durationMin: 50,
    drains: [
      { atFraction: 0.55, waterShare: 0.5, fibreShare: 0.7 },
      { atFraction: 0.9, waterShare: 0.5, fibreShare: 0.3 },
    ],
    assumption:
      'Delicate profile v1: 50 min cycle, two discharges; main-wash drain assumed to carry 70% of released fibres.',
  },
  thermal_disinfect: {
    program: 'thermal_disinfect',
    version: 1,
    durationMin: 85,
    drains: [
      { atFraction: 0.4, waterShare: 0.35, fibreShare: 0.55 },
      { atFraction: 0.68, waterShare: 0.35, fibreShare: 0.3 },
      { atFraction: 0.95, waterShare: 0.3, fibreShare: 0.15 },
    ],
    assumption:
      'Thermal-disinfect profile v1: 85 min cycle (healthcare linen), three discharges; main-wash drain assumed to carry 55% of released fibres.',
  },
};

export interface FormulaDef {
  id: string;
  name: string;
  version: number;
  description: string;
  definition: string;
}

export const FORMULAS: FormulaDef[] = [
  {
    id: 'batch_burden@1',
    name: 'batch_burden',
    version: 1,
    description: 'Predicted microfibre release of one wash batch.',
    definition:
      'burden_mg = mass_kg × shedding_rate(fabric_class) × program_modifier(program) × (is_first_wash ? first_wash_multiplier : 1). Range propagated from coefficient low/high bounds.',
  },
  {
    id: 'drain_forecast@1',
    name: 'drain_forecast',
    version: 1,
    description: 'Time-bucketed wastewater and fibre inflow from scheduled batches.',
    definition:
      'For each batch, distribute water (mass_kg × machine water rating) and predicted fibre burden across the drain events of its program profile; sum into 15-minute buckets.',
  },
  {
    id: 'capacity_risk@1',
    name: 'capacity_risk',
    version: 1,
    description: 'Holding-tank simulation of inflow vs SymbioMembrane treatment throughput.',
    definition:
      'Simulate tank level per bucket: level += inflow_L − throughput_L_min × 15. Bypass occurs when level would exceed tank capacity; risk level derives from projected headroom and bypass volume. Fibre bypass assumes bypassed water carries the bucket’s average fibre concentration.',
  },
];

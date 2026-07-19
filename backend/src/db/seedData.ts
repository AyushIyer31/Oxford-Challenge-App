/**
 * Reference topology for the pilot site. Shared by the seed script and the
 * pilot-dataset generator so simulated telemetry and the live system agree on
 * physical constants.
 */

export const SITE = {
  id: 'site_cherwell',
  name: 'Cherwell Commercial Laundry — Pilot Site',
  timezone: 'Europe/London',
  /** SymbioMembrane pilot skid rated hydraulic throughput (vendor spec, assumed until pilot-verified) */
  treatmentThroughputLMin: 20,
  /** Vendor-claimed capture efficiency; evidence stays 'assumed' until lab-verified */
  treatmentCaptureEfficiency: 0.9,
  captureEfficiencyEvidence: 'assumed' as const,
  holdingTankCapacityL: 1800,
  holdingTankLowL: 150,
};

export const MACHINES = [
  { id: 'mach_we1', name: 'Washer-extractor 1', capacityKg: 60, waterLPerKg: 11 },
  { id: 'mach_we2', name: 'Washer-extractor 2', capacityKg: 60, waterLPerKg: 11 },
  { id: 'mach_we3', name: 'Washer-extractor 3', capacityKg: 60, waterLPerKg: 11 },
  { id: 'mach_tun1', name: 'Tunnel washer 1', capacityKg: 120, waterLPerKg: 9 },
];

export const GATEWAYS = [
  { id: 'gw_tank', name: 'Holding tank level sensor', kind: 'tank_level', apiKey: 'gw-tank-dev-key' },
  { id: 'gw_flow', name: 'Membrane feed flow meter', kind: 'flow_meter', apiKey: 'gw-flow-dev-key' },
];

export const USERS = [
  {
    id: 'usr_manager',
    name: 'Priya Sharma',
    email: 'manager@symbioos.dev',
    role: 'manager' as const,
    password: 'symbio-manager',
  },
  {
    id: 'usr_operator',
    name: 'Tomás Silva',
    email: 'operator@symbioos.dev',
    role: 'operator' as const,
    password: 'symbio-operator',
  },
  {
    id: 'usr_viewer',
    name: 'Alex Chen',
    email: 'viewer@symbioos.dev',
    role: 'viewer' as const,
    password: 'symbio-viewer',
  },
];

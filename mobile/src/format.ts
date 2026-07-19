/** Formatting helpers. All time display is device-local. */

export function fmtTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${fmtTime(iso)}`;
}

/** "in 2 h 05 m" / "14 m ago" relative to now. */
export function fmtRelative(iso: string, now: Date = new Date()): string {
  const diffMs = new Date(iso).getTime() - now.getTime();
  const past = diffMs < 0;
  const totalMin = Math.round(Math.abs(diffMs) / 60_000);
  if (totalMin < 1) return past ? 'just now' : 'now';
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  const span = h > 0 ? `${h} h ${String(m).padStart(2, '0')} m` : `${m} m`;
  return past ? `${span} ago` : `in ${span}`;
}

export function fmtAge(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return 'never';
  return fmtRelative(iso, now);
}

/** Litres with sensible precision. */
export function fmtL(v: number | null | undefined): string {
  if (v == null) return '—';
  if (Math.abs(v) >= 10_000) return `${(v / 1000).toFixed(1)} m³`;
  return `${Math.round(v).toLocaleString()} L`;
}

/** Fibre mass: mg below 1 g, g above. */
export function fmtMass(mg: number | null | undefined): string {
  if (mg == null) return '—';
  if (Math.abs(mg) >= 1000) return `${(mg / 1000).toFixed(1)} g`;
  return `${Math.round(mg)} mg`;
}

export function fmtPct(v: number | null | undefined, dp = 0): string {
  if (v == null) return '—';
  return `${v.toFixed(dp)}%`;
}

export function fmtDurationMs(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export function shortHash(hash: string): string {
  return `${hash.slice(0, 8)}…`;
}

export const fabricLabel: Record<string, string> = {
  polyester: 'Polyester',
  poly_cotton: 'Poly-cotton',
  cotton: 'Cotton',
  microfibre_synthetic: 'Microfibre',
  acrylic_blend: 'Acrylic blend',
};

export const programLabel: Record<string, string> = {
  heavy_soil: 'Heavy soil',
  standard: 'Standard',
  delicate: 'Delicate',
  thermal_disinfect: 'Thermal disinfect',
};

export const actionLabel: Record<string, string> = {
  'recommendation.approved': 'Recommendation approved',
  'recommendation.dismissed': 'Recommendation dismissed',
  'schedule.applied': 'Schedule change applied',
  'optimizer.infeasible': 'Optimizer found no feasible change',
  'optimizer.failed': 'Optimizer run failed',
  'replay.started': 'Pilot replay started',
  'replay.paused': 'Pilot replay paused',
  'replay.stopped': 'Pilot replay stopped',
  'lab.approved': 'Lab result approved',
  'lab.rejected': 'Lab result rejected',
  'import.production': 'Production schedule imported',
};

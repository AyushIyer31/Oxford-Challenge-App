/**
 * SymbioOS design tokens — premium light "field operations" language.
 *
 * Deep forest greens for navigation and controls, warm white surfaces,
 * sage/mint supporting tones, photographic heroes with green overlays.
 * Chart series were validated with the dataviz palette validator against
 * the warm-white surface: water #0F86A6 + fibre #C27C10 — CVD worst pair
 * ΔE 80.9 (protan), chroma ≥ 0.1, contrast ≥ 3:1. Status colors are the
 * reserved scale and always ship with a text label, never color alone.
 */

export const color = {
  // brand greens
  forest: '#123D2E',
  forestDeep: '#0C2A1F',
  control: '#1B4D39',
  green: '#35745A',
  sage: '#9FC5AC',
  mint: '#DDF0E2',

  // planes
  page: '#F4F6F1', // warm white app background
  sheet: '#FFFFFF', // overlapping content sheet
  surface: '#FFFFFF', // cards
  tinted: '#EFF5EF', // green-tinted secondary card
  overlay: '#E7EEE7', // pressed / input fills
  hairline: 'rgba(16,24,20,0.07)',
  hairlineStrong: 'rgba(16,24,20,0.12)',

  // ink
  ink: '#101814',
  inkSecondary: '#5F6C64',
  inkMuted: '#8B968E',
  onDark: '#F6F9F5',
  onDarkDim: 'rgba(246,249,245,0.75)',

  // chart series (validated pair for light surface)
  water: '#0F86A6',
  waterDim: 'rgba(15,134,166,0.12)',
  fibre: '#C27C10',
  fibreDim: 'rgba(194,124,16,0.14)',

  // status (fixed, reserved — icon/label always accompanies)
  good: '#2E7D4F',
  warning: '#A96F0E',
  serious: '#BC5727',
  critical: '#C0453A',
  goodDim: 'rgba(46,125,79,0.12)',
  warningDim: 'rgba(169,111,14,0.12)',
  seriousDim: 'rgba(188,87,39,0.13)',
  criticalDim: 'rgba(192,69,58,0.12)',

  // provenance / replay chrome
  replay: '#6A5ACF',
  replayDim: 'rgba(106,90,207,0.12)',

  // chart chrome
  grid: 'rgba(16,24,20,0.06)',
  axis: 'rgba(16,24,20,0.22)',
} as const;

export const riskColor: Record<string, string> = {
  ok: color.good,
  elevated: color.warning,
  critical: color.serious,
  bypass: color.critical,
};

export const riskDim: Record<string, string> = {
  ok: 'rgba(46,125,79,0.0)',
  elevated: color.warningDim,
  critical: color.seriousDim,
  bypass: color.criticalDim,
};

export const riskLabel: Record<string, string> = {
  ok: 'Within capacity',
  elevated: 'Elevated',
  critical: 'Critical',
  bypass: 'Bypass projected',
};

export const space = (n: number) => n * 4;

export const radius = {
  sm: 10,
  md: 16,
  lg: 20, // secondary cards
  xl: 26, // primary cards
  sheet: 32, // overlapping sheet top corners
  pill: 999,
} as const;

/** Soft, realistic elevation. Green-tinted shadows sit naturally on warm white. */
export const shadow = {
  card: {
    shadowColor: '#123D2E',
    shadowOpacity: 0.07,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  sheet: {
    shadowColor: '#0C2A1F',
    shadowOpacity: 0.12,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: -8 },
    elevation: 8,
  },
  float: {
    shadowColor: '#0C2A1F',
    shadowOpacity: 0.28,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 12,
  },
} as const;

export const motion = {
  fast: 160,
  base: 240,
  slow: 380,
} as const;

export const font = {
  hero: 'Manrope_800ExtraBold',
  display: 'Manrope_700Bold',
  semibold: 'Manrope_600SemiBold',
  medium: 'Manrope_500Medium',
  regular: 'Manrope_400Regular',
  mono: 'IBMPlexMono_500Medium',
  monoRegular: 'IBMPlexMono_400Regular',
} as const;

export const type = {
  /** hero metric over photography or at the top of a sheet */
  hero: { fontFamily: font.hero, fontSize: 40, lineHeight: 46, color: color.ink },
  /** screen title */
  title: { fontFamily: font.display, fontSize: 29, lineHeight: 35, color: color.ink },
  h1: { fontFamily: font.display, fontSize: 22, lineHeight: 28, color: color.ink },
  h2: { fontFamily: font.semibold, fontSize: 17, lineHeight: 23, color: color.ink },
  body: { fontFamily: font.medium, fontSize: 15, lineHeight: 22, color: color.ink },
  bodySecondary: { fontFamily: font.medium, fontSize: 15, lineHeight: 22, color: color.inkSecondary },
  small: { fontFamily: font.medium, fontSize: 13, lineHeight: 19, color: color.inkSecondary },
  micro: {
    fontFamily: font.monoRegular,
    fontSize: 11,
    lineHeight: 15,
    color: color.inkMuted,
    letterSpacing: 0.4,
  },
  label: {
    fontFamily: font.semibold,
    fontSize: 12,
    lineHeight: 16,
    color: color.inkSecondary,
    letterSpacing: 1,
    textTransform: 'uppercase' as const,
  },
  num: { fontFamily: font.mono, fontSize: 15, lineHeight: 20, color: color.ink },
  numSmall: { fontFamily: font.monoRegular, fontSize: 12, lineHeight: 16, color: color.inkSecondary },
} as const;

export const evidenceMeta: Record<
  string,
  { label: string; short: string; tint: string; dim: string; description: string }
> = {
  measured: {
    label: 'Measured',
    short: 'M',
    tint: color.water,
    dim: color.waterDim,
    description: 'Read from a sensor, gateway, or imported production record.',
  },
  verified: {
    label: 'Verified',
    short: 'V',
    tint: color.good,
    dim: color.goodDim,
    description: 'Measured and cross-checked against an approved laboratory result.',
  },
  estimated: {
    label: 'Estimated',
    short: 'E',
    tint: color.fibre,
    dim: color.fibreDim,
    description: 'Computed by a versioned deterministic calculation from sourced inputs.',
  },
  assumed: {
    label: 'Assumed',
    short: 'A',
    tint: color.replay,
    dim: color.replayDim,
    description: 'A documented engineering assumption or literature coefficient.',
  },
  unavailable: {
    label: 'Unavailable',
    short: '—',
    tint: color.inkMuted,
    dim: 'rgba(139,150,142,0.12)',
    description: 'Required inputs are missing. SymbioOS never substitutes invented values.',
  },
} as const;

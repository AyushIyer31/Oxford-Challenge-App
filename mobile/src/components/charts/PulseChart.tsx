import React, { useMemo, useRef, useState } from 'react';
import { PanResponder, Text, View } from 'react-native';
import Svg, { Defs, Line, LinearGradient, Path, Rect, Stop, Text as SvgText } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import { color, font, riskColor, riskDim, riskLabel, space, type } from '../../theme';
import type { Forecast, ForecastBucket } from '../../api/types';
import { fmtL, fmtMass, fmtPct, fmtTime } from '../../format';

const H_LEVEL = 150; // tank-level panel height
const H_FIBRE = 58; // fibre inflow panel height
const GAP = 20; // gap between panels (holds fibre panel label)
const PAD_TOP = 16;
const PAD_BOTTOM = 20; // time axis labels
const CHART_H = PAD_TOP + H_LEVEL + GAP + H_FIBRE + PAD_BOTTOM;

/**
 * The capacity forecast chart: two panels on one shared time axis.
 *  top    — projected holding-tank level vs capacity, risk windows shaded
 *  bottom — predicted fibre inflow per 15-min bucket with uncertainty whiskers
 * Drag to scrub; the readout above the chart follows the finger.
 */
export function PulseChart({
  forecast,
  width,
  onSelectBucket,
}: {
  forecast: Forecast;
  width: number;
  onSelectBucket?: (bucket: ForecastBucket | null) => void;
}) {
  const [sel, setSel] = useState<number | null>(null);
  const buckets = forecast.buckets;
  const n = buckets.length;
  const capacity = forecast.tankCapacityL;
  const yMax = capacity * 1.15; // headroom to show overflow pressure
  const maxFibre = Math.max(1, ...buckets.map((b) => b.inflowFibreHigh));

  const x = (i: number) => (i / (n - 1)) * width;
  const yLevel = (v: number) => PAD_TOP + H_LEVEL - (Math.min(v, yMax) / yMax) * H_LEVEL;
  const fibreTop = PAD_TOP + H_LEVEL + GAP;
  const yFibre = (v: number) => fibreTop + H_FIBRE - (v / maxFibre) * H_FIBRE;

  const levelPath = useMemo(() => {
    let d = `M 0 ${yLevel(buckets[0]?.projectedTankL ?? 0).toFixed(1)}`;
    for (let i = 1; i < n; i++) d += ` L ${x(i).toFixed(1)} ${yLevel(buckets[i]!.projectedTankL).toFixed(1)}`;
    return d;
  }, [buckets, width]);

  const areaPath = useMemo(() => {
    const base = PAD_TOP + H_LEVEL;
    return `${levelPath} L ${width} ${base} L 0 ${base} Z`;
  }, [levelPath, width]);

  // Contiguous risk windows for shading.
  const riskBands = useMemo(() => {
    const bands: { from: number; to: number; risk: string }[] = [];
    let start = -1;
    let risk = 'ok';
    for (let i = 0; i <= n; i++) {
      const r = i < n ? buckets[i]!.risk : 'ok';
      if (r !== 'ok' && start === -1) {
        start = i;
        risk = r;
      } else if (start !== -1 && (r === 'ok' || r !== risk)) {
        bands.push({ from: start, to: i, risk });
        start = r !== 'ok' ? i : -1;
        risk = r;
      }
    }
    return bands;
  }, [buckets]);

  // Hour tick marks every 2 h.
  const hourTicks = useMemo(() => {
    const ticks: { i: number; label: string }[] = [];
    for (let i = 0; i < n; i++) {
      const d = new Date(buckets[i]!.start);
      if (d.getMinutes() === 0 && d.getHours() % 2 === 0) ticks.push({ i, label: fmtTime(buckets[i]!.start) });
    }
    return ticks;
  }, [buckets]);

  const peakIdx = useMemo(() => {
    if (!forecast.peak) return null;
    const t = new Date(forecast.peak.windowStart).getTime();
    const idx = buckets.findIndex((b) => new Date(b.start).getTime() >= t);
    return idx === -1 ? null : idx;
  }, [forecast]);

  const selRef = useRef<number | null>(null);
  const select = (idx: number | null) => {
    if (idx !== selRef.current) {
      selRef.current = idx;
      setSel(idx);
      onSelectBucket?.(idx == null ? null : (buckets[idx] ?? null));
      if (idx != null) Haptics.selectionAsync().catch(() => {});
    }
  };

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => select(clampIdx(e.nativeEvent.locationX)),
      onPanResponderMove: (e) => select(clampIdx(e.nativeEvent.locationX)),
      onPanResponderRelease: () => select(null),
      onPanResponderTerminate: () => select(null),
    }),
  ).current;

  function clampIdx(px: number): number {
    return Math.max(0, Math.min(n - 1, Math.round((px / width) * (n - 1))));
  }

  const selected = sel != null ? buckets[sel] : null;

  return (
    <View>
      {/* Readout: fixed height so scrubbing never shifts layout. */}
      <View style={{ height: 46, justifyContent: 'center' }}>
        {selected ? (
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space(3), flexWrap: 'wrap' }}>
            <Text style={[type.num, { fontFamily: font.display }]}>{fmtTime(selected.start)}</Text>
            <Text style={type.numSmall}>tank {fmtL(selected.projectedTankL)}</Text>
            <Text style={type.numSmall}>headroom {fmtPct(selected.headroomPct)}</Text>
            <Text style={[type.numSmall, { color: color.fibre }]}>+{fmtMass(selected.inflowFibreMg)}</Text>
            {selected.bypassL > 0 ? (
              <Text style={[type.numSmall, { color: color.critical }]}>bypass {fmtL(selected.bypassL)}</Text>
            ) : null}
          </View>
        ) : (
          <Text style={type.micro}>DRAG TO INSPECT · NEXT {((n * 15) / 60).toFixed(0)} H</Text>
        )}
      </View>

      <View {...pan.panHandlers} collapsable={false}>
        <Svg width={width} height={CHART_H}>
          <Defs>
            <LinearGradient id="levelFill" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={color.water} stopOpacity="0.22" />
              <Stop offset="1" stopColor={color.water} stopOpacity="0.02" />
            </LinearGradient>
          </Defs>

          {/* risk window shading (both panels) */}
          {riskBands.map((band, i) => (
            <Rect
              key={i}
              x={x(band.from)}
              y={PAD_TOP}
              width={x(Math.min(band.to, n - 1)) - x(band.from)}
              height={H_LEVEL + GAP + H_FIBRE}
              rx={6}
              fill={riskDim[band.risk] ?? 'transparent'}
            />
          ))}

          {/* grid: capacity + half capacity */}
          <Line x1={0} x2={width} y1={yLevel(capacity)} y2={yLevel(capacity)} stroke={color.critical} strokeWidth={1.2} strokeDasharray="6 5" opacity={0.85} />
          <SvgText x={width - 4} y={yLevel(capacity) - 5} fill={color.inkSecondary} fontSize={10} fontFamily="IBMPlexMono_400Regular" textAnchor="end">
            tank capacity {fmtL(capacity)}
          </SvgText>
          <Line x1={0} x2={width} y1={yLevel(capacity / 2)} y2={yLevel(capacity / 2)} stroke={color.grid} strokeWidth={1} />

          {/* projected level */}
          <Path d={areaPath} fill="url(#levelFill)" />
          <Path d={levelPath} stroke={color.water} strokeWidth={2.2} fill="none" strokeLinejoin="round" strokeLinecap="round" />

          {/* fibre inflow bars with uncertainty whiskers */}
          {buckets.map((b, i) => {
            if (b.inflowFibreHigh <= 0) return null;
            const bw = Math.max(2.5, width / n - 2.5);
            const bx = x(i) - bw / 2;
            return (
              <React.Fragment key={i}>
                <Rect
                  x={bx}
                  y={yFibre(b.inflowFibreMg)}
                  width={bw}
                  height={Math.max(2, fibreTop + H_FIBRE - yFibre(b.inflowFibreMg))}
                  rx={2.5}
                  fill={color.fibre}
                  opacity={sel == null || sel === i ? 0.92 : 0.38}
                />
                <Line
                  x1={x(i)}
                  x2={x(i)}
                  y1={yFibre(b.inflowFibreHigh)}
                  y2={yFibre(b.inflowFibreLow)}
                  stroke={color.fibre}
                  strokeWidth={1}
                  opacity={0.45}
                />
              </React.Fragment>
            );
          })}
          <SvgText x={0} y={fibreTop - 7} fill={color.inkSecondary} fontSize={10} fontFamily="IBMPlexMono_400Regular">
            fibre inflow / 15 min · whisker = coefficient bounds
          </SvgText>

          {/* peak flag */}
          {peakIdx != null ? (
            <>
              <Line x1={x(peakIdx)} x2={x(peakIdx)} y1={PAD_TOP - 6} y2={PAD_TOP + H_LEVEL} stroke={color.critical} strokeWidth={1.2} />
              <SvgText
                x={Math.min(x(peakIdx) + 6, width - 70)}
                y={PAD_TOP + 4}
                fill={color.critical}
                fontSize={10}
                fontFamily="IBMPlexMono_500Medium"
              >
                PEAK {fmtTime(forecast.peak!.windowStart)}
              </SvgText>
            </>
          ) : null}

          {/* scrub cursor */}
          {sel != null ? (
            <Line x1={x(sel)} x2={x(sel)} y1={PAD_TOP} y2={fibreTop + H_FIBRE} stroke={color.ink} strokeWidth={1.2} opacity={0.8} />
          ) : null}

          {/* time axis */}
          {hourTicks.map((t) => (
            <React.Fragment key={t.i}>
              <Line x1={x(t.i)} x2={x(t.i)} y1={fibreTop + H_FIBRE} y2={fibreTop + H_FIBRE + 4} stroke={color.axis} strokeWidth={1} />
              <SvgText
                x={x(t.i)}
                y={CHART_H - 4}
                fill={color.inkMuted}
                fontSize={10}
                fontFamily="IBMPlexMono_400Regular"
                textAnchor={t.i === 0 ? 'start' : 'middle'}
              >
                {t.label}
              </SvgText>
            </React.Fragment>
          ))}
        </Svg>
      </View>

      {/* legend: identity is never color alone */}
      <View style={{ flexDirection: 'row', gap: space(4), marginTop: space(2), flexWrap: 'wrap' }}>
        <LegendSwatch tint={color.water} label="Projected tank level" />
        <LegendSwatch tint={color.fibre} label="Predicted fibre inflow" />
        {forecast.peak ? <LegendSwatch tint={color.critical} label={riskLabel.bypass!} /> : null}
      </View>
    </View>
  );
}

function LegendSwatch({ tint, label }: { tint: string; label: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: 12, height: 4, borderRadius: 2, backgroundColor: tint }} />
      <Text style={type.micro}>{label}</Text>
    </View>
  );
}

export { riskColor };

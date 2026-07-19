import React, { useMemo } from 'react';
import { ScrollView, Text, View } from 'react-native';
import Svg, { G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { color, riskColor, space, type } from '../../theme';
import type { ApiBatch, Forecast } from '../../api/types';
import { fmtTime } from '../../format';

const PX_PER_HOUR = 78;
const LANE_H = 42;
const LANE_GAP = 10;
const HEADER_H = 22; // time axis
const RIBBON_H = 12; // capacity risk ribbon
const DRAIN_H = 12; // drain tick zone under each lane

/**
 * The Pollution Control Strip: production ahead of the wastewater peak.
 * One lane per machine; rounded batch blocks with drain-event ticks sized by
 * fibre share; the capacity-risk ribbon runs along the bottom on the same
 * time axis, so cause (batches) and effect (risk) line up vertically.
 */
export function ControlStrip({
  batches,
  forecast,
  machines,
}: {
  batches: ApiBatch[];
  forecast: Forecast;
  machines: { id: string; name: string }[];
}) {
  const router = useRouter();
  const t0 = new Date(forecast.horizonStart).getTime() - 3_600_000; // 1 h of history
  const t1 = new Date(forecast.horizonEnd).getTime();
  const totalW = ((t1 - t0) / 3_600_000) * PX_PER_HOUR;
  const x = (iso: string | number) =>
    (((typeof iso === 'number' ? iso : new Date(iso).getTime()) - t0) / 3_600_000) * PX_PER_HOUR;

  const laneY = (idx: number) => HEADER_H + idx * (LANE_H + DRAIN_H + LANE_GAP);
  const ribbonY = HEADER_H + machines.length * (LANE_H + DRAIN_H + LANE_GAP) + 4;
  const totalH = ribbonY + RIBBON_H + 18;

  const hourMarks = useMemo(() => {
    const marks: number[] = [];
    const first = Math.ceil(t0 / 3_600_000) * 3_600_000;
    for (let t = first; t <= t1; t += 3_600_000) marks.push(t);
    return marks;
  }, [t0, t1]);

  const nowX = x(forecast.generatedAt);
  const maxFibre = Math.max(
    1,
    ...batches.flatMap((b) => (b.burden?.value ?? 0) * Math.max(...b.drainEvents.map((d) => d.fibreShare), 0)),
  );

  return (
    <View>
      <View style={{ flexDirection: 'row' }}>
        {/* fixed machine-label rail */}
        <View style={{ width: 46, paddingTop: HEADER_H }}>
          {machines.map((m) => (
            <View
              key={m.id}
              style={{ height: LANE_H + DRAIN_H + LANE_GAP, justifyContent: 'center' }}
            >
              <Text style={[type.micro, { fontSize: 10 }]}>{shortName(m.name)}</Text>
            </View>
          ))}
          <View style={{ height: RIBBON_H + 4, justifyContent: 'center' }}>
            <Text style={[type.micro, { fontSize: 9 }]}>RISK</Text>
          </View>
        </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentOffset={{ x: Math.max(0, nowX - 60), y: 0 }}>
        <Svg width={totalW} height={totalH}>
          {/* hour grid + labels */}
          {hourMarks.map((t) => (
            <G key={t}>
              <Line x1={x(t)} x2={x(t)} y1={HEADER_H} y2={ribbonY + RIBBON_H} stroke={color.grid} strokeWidth={1} />
              <SvgText x={x(t) + 3} y={13} fill={color.inkMuted} fontSize={10} fontFamily="IBMPlexMono_400Regular">
                {fmtTime(new Date(t).toISOString())}
              </SvgText>
            </G>
          ))}

          {/* machine lanes */}
          {machines.map((m, mi) => {
            const y = laneY(mi);
            return (
              <G key={m.id}>
                <Rect x={0} y={y} width={totalW} height={LANE_H} fill={color.tinted} rx={10} />
                {batches
                  .filter((b) => b.machineId === m.id && b.status !== 'cancelled')
                  .map((b) => {
                    const bx = x(b.plannedStart);
                    const bw = Math.max(22, (b.programDurationMin / 60) * PX_PER_HOUR);
                    const running = b.status === 'running' || b.status === 'draining';
                    const done = b.status === 'completed';
                    const moved = b.originalPlannedStart && b.originalPlannedStart !== b.plannedStart;
                    return (
                      <G key={b.id}>
                        {/* ghost of the original (pre-intervention) slot */}
                        {moved ? (
                          <Rect
                            x={x(b.originalPlannedStart!)}
                            y={y + 17}
                            width={bw}
                            height={LANE_H - 21}
                            rx={8}
                            fill="none"
                            stroke={color.replay}
                            strokeWidth={1.2}
                            strokeDasharray="4 3"
                          />
                        ) : null}
                        <Rect
                          x={bx}
                          y={y + 17}
                          width={bw}
                          height={LANE_H - 21}
                          rx={8}
                          fill={done ? color.overlay : color.surface}
                          stroke={running ? color.water : moved ? color.replay : color.hairlineStrong}
                          strokeWidth={running || moved ? 1.6 : 1}
                          opacity={done ? 0.55 : 1}
                          onPress={() => {
                            Haptics.selectionAsync().catch(() => {});
                            router.push(`/batch/${b.id}`);
                          }}
                        />
                        <SvgText
                          x={bx + 7}
                          y={y + LANE_H - 8}
                          fill={done ? color.inkMuted : color.ink}
                          fontSize={10}
                          fontFamily="Manrope_600SemiBold"
                          onPress={() => router.push(`/batch/${b.id}`)}
                        >
                          {truncate(b.customerRef, bw / 6)}
                        </SvgText>
                        {/* drain ticks: height encodes fibre share of this batch */}
                        {b.drainEvents.map((d, di) => {
                          const fibre = (b.burden?.value ?? 0) * d.fibreShare;
                          const h = b.burden?.value == null ? 3 : Math.max(3, (fibre / maxFibre) * DRAIN_H);
                          return (
                            <Rect
                              key={di}
                              x={x(d.at) - 1.5}
                              y={y + LANE_H + (DRAIN_H - h)}
                              width={3}
                              height={h}
                              rx={1.5}
                              fill={b.burden?.value == null ? color.inkMuted : color.fibre}
                            />
                          );
                        })}
                      </G>
                    );
                  })}
              </G>
            );
          })}

          {/* capacity-risk ribbon (aligned with lanes above) */}
          {forecast.buckets.map((b, i) => {
            const bx = x(b.start);
            const bw = x(b.end) - bx;
            return (
              <Rect
                key={i}
                x={bx}
                y={ribbonY}
                width={bw + 0.5}
                height={RIBBON_H}
                fill={b.risk === 'ok' ? color.mint : riskColor[b.risk]}
                opacity={b.risk === 'ok' ? 0.9 : 0.95}
              />
            );
          })}

          {/* now line */}
          <Line x1={nowX} x2={nowX} y1={HEADER_H - 4} y2={ribbonY + RIBBON_H} stroke={color.forest} strokeWidth={1.6} opacity={0.9} />
          <Path d={`M ${nowX - 4} ${HEADER_H - 4} L ${nowX + 4} ${HEADER_H - 4} L ${nowX} ${HEADER_H + 2} Z`} fill={color.forest} />
        </Svg>
      </ScrollView>
      </View>

      <View style={{ flexDirection: 'row', gap: space(4), marginTop: space(2), flexWrap: 'wrap' }}>
        <Legend tint={color.fibre} label="Drain event (height = fibre load)" />
        <Legend tint={color.water} label="Running" />
        <Legend tint={color.replay} label="Rescheduled (ghost = original)" />
        <Legend tint={riskColor.bypass!} label="Projected bypass" />
      </View>
    </View>
  );
}

/** "Washer-extractor 2" → "WE 2" for the fixed rail. */
function shortName(name: string): string {
  const words = name.split(/[\s-]+/);
  const digits = words.filter((w) => /^\d+$/.test(w)).join('');
  const initials = words
    .filter((w) => !/^\d+$/.test(w))
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');
  return digits ? `${initials} ${digits}` : initials;
}

function truncate(s: string, maxChars: number): string {
  const m = Math.max(3, Math.floor(maxChars));
  return s.length > m ? `${s.slice(0, m - 1)}…` : s;
}

function Legend({ tint, label }: { tint: string; label: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: 8, height: 8, borderRadius: 3, backgroundColor: tint }} />
      <Text style={type.micro}>{label}</Text>
    </View>
  );
}

import React, { useMemo } from 'react';
import { RefreshControl, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useShiftPulse } from '../../src/hooks/queries';
import { useAuth } from '../../src/state/AuthContext';
import { color, font, radius, riskColor, space, type } from '../../src/theme';

const heroRiskLabel: Record<string, string> = {
  ok: 'In capacity',
  elevated: 'Elevated',
  critical: 'Critical',
  bypass: 'Bypass ahead',
};
import { Card, Label, StatusPill, Tap } from '../../src/components/core';
import { Hero, HeroStatusBar, Sheet } from '../../src/components/Hero';
import { RiskRing } from '../../src/components/RiskRing';
import { SourcedNumber, EvidenceBadge } from '../../src/components/SourcedNumber';
import { ErrorState, LoadingState, QualityNotes } from '../../src/components/states';
import { TAB_BAR_CLEARANCE } from '../../src/components/FloatingTabBar';
import { fabricLabel, fmtAge, fmtL, fmtMass, fmtPct, fmtRelative, fmtTime } from '../../src/format';

function shiftName(iso: string): string {
  const h = new Date(iso).getHours();
  if (h >= 5 && h < 13) return 'Morning shift';
  if (h >= 13 && h < 21) return 'Afternoon shift';
  return 'Night shift';
}

/**
 * Shift Pulse — the first screen. Immersive hero with the live capacity ring,
 * then a warm-white sheet: what is happening, what is coming, and the one
 * action that matters.
 */
export default function ShiftPulse() {
  const { user } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const { data, isLoading, error, refetch, isRefetching, dataUpdatedAt } = useShiftPulse();

  const overall = useMemo(() => {
    if (!data) return 'ok';
    const f = data.forecast;
    if (f.totals.bypassL > 0) return 'bypass';
    return f.buckets.reduce<string>(
      (acc, b) => (b.risk === 'critical' ? 'critical' : acc === 'critical' ? acc : b.risk === 'elevated' ? 'elevated' : acc),
      'ok',
    );
  }, [data]);

  if (isLoading) {
    return <LoadingState message="Building the 12-hour capacity forecast from the current schedule…" full />;
  }
  if (error || !data) {
    return <ErrorState error={error} onRetry={refetch} full />;
  }

  const f = data.forecast;
  const rec = data.recommendation;
  const peak = f.peak;
  const headroomPct =
    f.tankLevelNow.value != null ? Math.max(0, (1 - f.tankLevelNow.value / f.tankCapacityL) * 100) : null;

  const running = data.batches.filter((b) => b.status === 'running' || b.status === 'draining');
  const upcoming = data.batches.filter((b) => b.status === 'scheduled').slice(0, 8);

  const summary =
    peak && f.totals.bypassL > 0
      ? `Drains from the ${shiftName(data.serverTime).toLowerCase()} plan will exceed treatment capacity ${fmtRelative(
          peak.windowStart,
        )}. Projected untreated bypass ${fmtL(f.totals.bypassL)}, carrying about ${fmtMass(f.totals.bypassFibreMg)} of microfibre.`
      : peak
        ? `Inflow clusters ${fmtRelative(peak.windowStart)} will squeeze tank headroom to ${Math.max(
            0,
            Math.round(((f.tankCapacityL - peak.maxProjectedTankL) / f.tankCapacityL) * 100),
          )}%, but every drain stays within treatment capacity — no untreated bypass projected.`
        : 'Every scheduled drain in the next 12 hours stays within SymbioMembrane treatment capacity.';

  return (
    <View style={{ flex: 1, backgroundColor: color.page }}>
      <HeroStatusBar />
      <ScrollView
        contentContainerStyle={{ paddingBottom: TAB_BAR_CLEARANCE }}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={color.onDark} />}
      >
        {/* ------------------------------------------------------------ hero */}
        <Hero source={require('../../assets/heroes/hero-water.jpg')} height={Math.max(340, height * 0.4)}>
          <View style={{ flex: 1, paddingTop: insets.top + space(2), paddingHorizontal: space(5) }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingRight: space(14) }}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space(2),
                  flexShrink: 1,
                  marginRight: space(2),
                  backgroundColor: 'rgba(255,255,255,0.14)',
                  borderRadius: radius.pill,
                  paddingHorizontal: space(3.5),
                  paddingVertical: space(1.5),
                }}
              >
                <MaterialCommunityIcons name="factory" size={14} color={color.onDark} />
                <Text style={{ fontFamily: font.semibold, fontSize: 13, color: color.onDark, flexShrink: 1 }} numberOfLines={1}>
                  {data.site.name.split('—')[0]?.trim()}
                </Text>
              </View>
              <StatusPill onDark tint={riskColor[overall] ?? color.good} label={heroRiskLabel[overall] ?? 'In capacity'} compact />
            </View>

            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: space(13) }}>
              <View
                style={{
                  borderRadius: 999,
                  padding: space(3),
                  backgroundColor: 'rgba(12,42,31,0.35)',
                }}
              >
                <RiskRing
                  size={168}
                  onDark
                  fraction={headroomPct != null ? headroomPct / 100 : 0.02}
                  tint={riskColor[overall] ?? color.good}
                  value={headroomPct != null ? `${Math.round(headroomPct)}` : '—'}
                  unit={headroomPct != null ? '%' : undefined}
                  caption="tank headroom"
                />
              </View>
              <View style={{ flexDirection: 'row', gap: space(2), marginTop: space(4) }}>
                {peak ? (
                  <View style={pillStyle}>
                    <MaterialCommunityIcons name="clock-alert-outline" size={13} color={color.onDark} />
                    <Text style={pillText}>Peak {fmtTime(peak.windowStart)}</Text>
                  </View>
                ) : (
                  <View style={pillStyle}>
                    <MaterialCommunityIcons name="check" size={13} color={color.onDark} />
                    <Text style={pillText}>No peak in 12 h</Text>
                  </View>
                )}
                {data.replay ? (
                  <Tap onPress={() => router.push('/(tabs)/more')} haptic="none" accessibilityLabel="Replay details">
                    <View style={[pillStyle, { backgroundColor: 'rgba(122,106,223,0.42)' }]}>
                      <MaterialCommunityIcons name="history" size={13} color={color.onDark} />
                      <Text style={pillText}>Replay</Text>
                    </View>
                  </Tap>
                ) : null}
                <View style={pillStyle}>
                  <MaterialCommunityIcons name="sync" size={13} color={color.onDark} />
                  <Text style={pillText}>{fmtAge(new Date(dataUpdatedAt).toISOString())}</Text>
                </View>
              </View>
            </View>
          </View>
        </Hero>

        {/* ----------------------------------------------------------- sheet */}
        <Sheet style={{ paddingHorizontal: space(5), paddingTop: space(7), gap: space(4) }}>
          <View>
            <Text style={type.title}>
              {shiftName(data.serverTime)}
              {user ? `, ${user.name.split(' ')[0]}` : ''}
            </Text>
            <Text style={[type.bodySecondary, { marginTop: space(2) }]}>{summary}</Text>
          </View>

          {/* priority recommendation */}
          {rec && (rec.status === 'proposed' || rec.status === 'infeasible') ? (
            <Tap onPress={() => router.push(`/recommendation/${rec.id}`)} haptic="medium">
              <Card tone="forest" style={{ gap: space(2) }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Label style={{ color: color.sage }}>
                    {rec.status === 'proposed' ? 'Recommended action' : 'Needs a decision'}
                  </Label>
                  <MaterialCommunityIcons name="arrow-top-right" size={18} color={color.sage} />
                </View>
                <Text style={[type.h1, { color: color.onDark }]}>{rec.title}</Text>
                {rec.status === 'proposed' && rec.expectedPeakReductionPct != null ? (
                  <Text style={[type.body, { color: color.onDarkDim }]}>
                    Re-sequencing {rec.proposedMoves.length} batch{rec.proposedMoves.length === 1 ? '' : 'es'} within
                    delivery windows cuts projected bypass by{' '}
                    <Text style={{ fontFamily: font.display, color: color.mint }}>
                      {fmtPct(rec.expectedPeakReductionPct)}
                    </Text>
                    . Review and approve — the optimizer re-runs on live state.
                  </Text>
                ) : (
                  <Text style={[type.body, { color: color.onDarkDim }]} numberOfLines={3}>
                    {rec.rationale}
                  </Text>
                )}
              </Card>
            </Tap>
          ) : null}

          {/* sourced stat row */}
          <View style={{ flexDirection: 'row', gap: space(3) }}>
            <Card tone="tinted" style={{ flex: 1, padding: space(4) }}>
              <SourcedNumber sv={f.tankLevelNow} format={fmtL} label="Tank now" big />
            </Card>
            <Card tone="tinted" style={{ flex: 1, padding: space(4) }}>
              <SourcedNumber sv={f.totals.predictedFibreMg} format={fmtMass} label="Fibre · 12 h" big />
            </Card>
          </View>

          {/* in the machines now */}
          {running.length > 0 ? (
            <View style={{ gap: space(2) }}>
              <Label>In the machines now</Label>
              <Card style={{ paddingVertical: space(2), gap: 0 }}>
                {running.map((b, i) => (
                  <Tap key={b.id} onPress={() => router.push(`/batch/${b.id}`)}>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: space(3),
                        paddingVertical: space(3),
                        borderTopWidth: i === 0 ? 0 : 1,
                        borderTopColor: color.hairline,
                      }}
                    >
                      <View
                        style={{
                          width: 38,
                          height: 38,
                          borderRadius: 13,
                          backgroundColor: b.status === 'draining' ? color.fibreDim : color.waterDim,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <MaterialCommunityIcons
                          name={b.status === 'draining' ? 'wave-arrow-down' : 'rotate-3d-variant'}
                          size={19}
                          color={b.status === 'draining' ? color.fibre : color.water}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={type.h2} numberOfLines={1}>
                          {b.customerRef}
                        </Text>
                        <Text style={type.small}>
                          {b.machineName} · {b.status === 'draining' ? 'draining' : 'washing'} · started {fmtTime(b.plannedStart)}
                        </Text>
                      </View>
                      <MaterialCommunityIcons name="chevron-right" size={20} color={color.inkMuted} />
                    </View>
                  </Tap>
                ))}
              </Card>
            </View>
          ) : null}

          {/* coming up — swipeable */}
          {upcoming.length > 0 ? (
            <View style={{ gap: space(2) }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Label>Coming up</Label>
                <Tap onPress={() => router.push('/(tabs)/schedule')} haptic="none">
                  <Text style={[type.small, { color: color.green, fontFamily: font.semibold }]}>Full schedule</Text>
                </Tap>
              </View>
            </View>
          ) : null}
        </Sheet>

        {upcoming.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: space(5), gap: space(3), paddingTop: space(3) }}
            style={{ backgroundColor: color.page }}
          >
            {upcoming.map((b) => {
              const isDriver = peak?.driverBatchIds.includes(b.id);
              return (
                <Tap key={b.id} onPress={() => router.push(`/batch/${b.id}`)}>
                  <Card
                    style={{
                      width: 210,
                      gap: space(2),
                      padding: space(4),
                      ...(isDriver ? { borderWidth: 1.5, borderColor: color.serious } : {}),
                    }}
                  >
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={[type.label, { color: isDriver ? color.serious : color.inkSecondary }]}>
                        {fmtTime(b.plannedStart)}
                      </Text>
                      {isDriver ? (
                        <MaterialCommunityIcons name="alert-circle" size={15} color={color.serious} />
                      ) : null}
                    </View>
                    <Text style={type.h2} numberOfLines={2}>
                      {b.customerRef}
                    </Text>
                    <Text style={type.small}>
                      {b.massKg} kg {fabricLabel[b.fabricClass] ?? b.fabricClass}
                    </Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
                      <Text style={[type.numSmall, { color: b.burden?.value != null ? color.fibre : color.inkMuted }]}>
                        {b.burden?.value != null ? `≈ ${fmtMass(b.burden.value)} fibre` : 'burden n/a'}
                      </Text>
                      {b.burden ? <EvidenceBadge evidence={b.burden.evidence} compact /> : null}
                    </View>
                  </Card>
                </Tap>
              );
            })}
          </ScrollView>
        ) : null}

        <View style={{ paddingHorizontal: space(5), paddingTop: space(4), gap: space(3), backgroundColor: color.page }}>
          <QualityNotes notes={f.quality} />
          <Text style={[type.micro, { textAlign: 'center' }]}>
            SERVER {data.durationMs.toFixed(0)} MS · UPDATED {fmtAge(new Date(dataUpdatedAt).toISOString()).toUpperCase()} ·
            EVERY VALUE CARRIES ITS EVIDENCE
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

const pillStyle = {
  flexDirection: 'row' as const,
  alignItems: 'center' as const,
  gap: 5,
  backgroundColor: 'rgba(255,255,255,0.14)',
  borderRadius: 999,
  paddingHorizontal: 12,
  paddingVertical: 6,
};

const pillText = { fontFamily: font.semibold, fontSize: 12, color: color.onDark };

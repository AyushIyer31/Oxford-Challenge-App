import React, { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useShiftPulse } from '../../src/hooks/queries';
import { color, font, radius, space, type } from '../../src/theme';
import { Card, Label, Tap } from '../../src/components/core';
import { ErrorState, EmptyState, LoadingState, QualityNotes } from '../../src/components/states';
import { PulseChart } from '../../src/components/charts/PulseChart';
import { TAB_BAR_CLEARANCE } from '../../src/components/FloatingTabBar';
import { ReplayBanner } from '../../src/components/ReplayBanner';
import { fabricLabel, fmtL, fmtMass, fmtRelative, fmtTime } from '../../src/format';
import type { ForecastBucket } from '../../src/api/types';

/**
 * Pollution Forecast — the analytical screen. Burden vs treatment capacity
 * over the next 12 hours, the textile classes driving it, and the evidence
 * chain one tap away. Warm white, no hero: this screen is for reading.
 */
export default function ForecastScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { data, isLoading, error, refetch, isRefetching } = useShiftPulse();
  const [, setScrub] = useState<ForecastBucket | null>(null);

  const breakdown = useMemo(() => {
    if (!data) return [];
    const byFabric = new Map<string, { mg: number; low: number; high: number; batches: number }>();
    for (const b of data.batches) {
      if (b.status === 'completed' || b.status === 'cancelled') continue;
      if (b.burden?.value == null) continue;
      const cur = byFabric.get(b.fabricClass) ?? { mg: 0, low: 0, high: 0, batches: 0 };
      cur.mg += b.burden.value;
      cur.low += b.burden.range?.low ?? b.burden.value;
      cur.high += b.burden.range?.high ?? b.burden.value;
      cur.batches += 1;
      byFabric.set(b.fabricClass, cur);
    }
    const total = [...byFabric.values()].reduce((s, v) => s + v.mg, 0);
    return [...byFabric.entries()]
      .map(([fabric, v]) => ({ fabric, ...v, share: total > 0 ? v.mg / total : 0 }))
      .sort((a, b) => b.mg - a.mg);
  }, [data]);

  if (isLoading) return <LoadingState message="Computing the drain forecast and capacity simulation…" full />;
  if (error || !data) return <ErrorState error={error} onRetry={refetch} full />;

  const f = data.forecast;
  const chartWidth = width - space(5) * 2 - space(5) * 2;

  const insight = f.peak
    ? `The ${fmtTime(f.peak.windowStart)}–${fmtTime(f.peak.windowEnd)} window is driven by ${
        f.peak.driverBatchIds.length
      } batches draining together. Without intervention the tank overflows and ≈${fmtL(
        f.totals.bypassL,
      )} bypasses treatment ${fmtRelative(f.peak.windowStart)}.`
    : 'Inflow stays inside the membrane’s treatment rate all shift; the holding tank absorbs every drain cluster.';

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.page }} edges={['top']}>
      <ScrollView
        contentContainerStyle={{ padding: space(5), gap: space(4), paddingBottom: TAB_BAR_CLEARANCE }}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={color.inkSecondary} />}
      >
        <View>
          <Text style={type.title}>Pollution Forecast</Text>
          <Text style={[type.small, { marginTop: space(1) }]}>
            Next 12 hours · generated {fmtTime(f.generatedAt)} · 15-minute resolution
          </Text>
        </View>

        <ReplayBanner replay={data.replay} />

        {data.batches.length === 0 ? (
          <EmptyState
            title="No production schedule loaded"
            body="Import today's wash plan or start the pilot replay from the More tab to see the burden forecast."
          />
        ) : (
          <>
            {/* central visualization */}
            <Card style={{ gap: space(1) }}>
              <Label>Tank level vs treatment capacity</Label>
              <PulseChart forecast={f} width={chartWidth} onSelectBucket={setScrub} />
            </Card>

            {/* plain-language insight */}
            <Card tone="tinted" style={{ flexDirection: 'row', gap: space(3), alignItems: 'flex-start' }}>
              <View
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 14,
                  backgroundColor: color.sheet,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <MaterialCommunityIcons
                  name={f.peak ? 'lightbulb-alert-outline' : 'lightbulb-outline'}
                  size={20}
                  color={f.peak ? color.serious : color.green}
                />
              </View>
              <View style={{ flex: 1, gap: space(1) }}>
                <Text style={type.h2}>{f.peak ? 'Why this peak happens' : 'All clear'}</Text>
                <Text style={type.small}>{insight}</Text>
                <Tap onPress={() => router.push(`/evidence/${f.calculationId}`)} haptic="none">
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 30 }}>
                    <MaterialCommunityIcons name="source-branch" size={14} color={color.green} />
                    <Text style={[type.small, { color: color.green, fontFamily: font.semibold }]}>
                      Open the evidence chain
                    </Text>
                  </View>
                </Tap>
              </View>
            </Card>

            {/* burden breakdown by textile class */}
            <Card style={{ gap: space(3) }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <Label>Incoming burden by textile</Label>
                <Text style={type.numSmall}>
                  Σ {fmtMass(f.totals.predictedFibreMg.value)}{' '}
                  {f.totals.predictedFibreMg.range
                    ? `[${fmtMass(f.totals.predictedFibreMg.range.low)}–${fmtMass(f.totals.predictedFibreMg.range.high)}]`
                    : ''}
                </Text>
              </View>
              {breakdown.length === 0 ? (
                <Text style={type.small}>
                  No batch burdens are computable yet — coefficients or production records are missing.
                </Text>
              ) : (
                breakdown.map((row) => (
                  <View key={row.fabric} style={{ gap: 5 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <Text style={type.body}>
                        {fabricLabel[row.fabric] ?? row.fabric}
                        <Text style={type.small}>
                          {' '}
                          · {row.batches} batch{row.batches === 1 ? '' : 'es'}
                        </Text>
                      </Text>
                      <Text style={type.num}>{fmtMass(row.mg)}</Text>
                    </View>
                    <View style={{ height: 10, borderRadius: 5, backgroundColor: color.tinted, overflow: 'hidden' }}>
                      <View
                        style={{
                          width: `${Math.max(3, row.share * 100)}%`,
                          height: '100%',
                          borderRadius: 5,
                          backgroundColor: color.fibre,
                          opacity: 0.55 + 0.45 * row.share,
                        }}
                      />
                    </View>
                    <Text style={type.numSmall}>
                      {(row.share * 100).toFixed(0)}% of predicted load · range {fmtMass(row.low)}–{fmtMass(row.high)}
                    </Text>
                  </View>
                ))
              )}
              <Text style={type.micro}>
                ESTIMATED FROM LITERATURE SHEDDING COEFFICIENTS · TAP ANY BATCH FOR ITS FULL CHAIN
              </Text>
            </Card>

            <QualityNotes notes={f.quality} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

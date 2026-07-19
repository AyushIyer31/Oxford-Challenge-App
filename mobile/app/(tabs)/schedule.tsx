import React, { useMemo } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useShiftPulse } from '../../src/hooks/queries';
import { color, space, type } from '../../src/theme';
import { Card, Label, StatusPill, Tap } from '../../src/components/core';
import { ErrorState, EmptyState, LoadingState } from '../../src/components/states';
import { ReplayBanner } from '../../src/components/ReplayBanner';
import { ControlStrip } from '../../src/components/charts/ControlStrip';
import { TAB_BAR_CLEARANCE } from '../../src/components/FloatingTabBar';
import { fabricLabel, fmtMass, fmtTime, programLabel } from '../../src/format';
import { EvidenceBadge } from '../../src/components/SourcedNumber';

const statusMeta: Record<string, { label: string; tint: string; dim?: string }> = {
  scheduled: { label: 'Scheduled', tint: color.inkSecondary },
  running: { label: 'Running', tint: color.water, dim: color.waterDim },
  draining: { label: 'Draining', tint: color.fibre, dim: color.fibreDim },
  completed: { label: 'Completed', tint: color.good, dim: color.goodDim },
  held: { label: 'Held', tint: color.warning, dim: color.warningDim },
};

/** Pollution Control Strip: machines × time, drains, and the risk ribbon. */
export default function Schedule() {
  const { data, isLoading, error, refetch, isRefetching } = useShiftPulse();
  const router = useRouter();

  const machines = useMemo(() => {
    if (!data) return [];
    const seen = new Map<string, string>();
    for (const b of data.batches) seen.set(b.machineId, b.machineName);
    return [...seen.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [data]);

  if (isLoading) return <LoadingState message="Loading the production schedule and drain forecast…" full />;
  if (error || !data) return <ErrorState error={error} onRetry={refetch} full />;

  const upcoming = data.batches.filter((b) => b.status !== 'completed' && b.status !== 'cancelled');
  const done = data.batches.filter((b) => b.status === 'completed');

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.page }} edges={['top']}>
      <ScrollView
        contentContainerStyle={{ padding: space(5), gap: space(4), paddingBottom: TAB_BAR_CLEARANCE }}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={color.inkSecondary} />}
      >
        <View>
          <Text style={type.title}>Control Strip</Text>
          <Text style={[type.small, { marginTop: space(1) }]}>
            Production upstream, capacity downstream — every drain tick lands on the SymbioMembrane risk ribbon.
          </Text>
        </View>

        <ReplayBanner replay={data.replay} />

        {data.batches.length === 0 ? (
          <EmptyState
            title="No production schedule loaded"
            body="Import today's wash plan from the production system, or start the pilot replay from the More tab, to see the drain forecast."
          />
        ) : (
          <Card style={{ paddingHorizontal: space(3) }}>
            <ControlStrip batches={data.batches} forecast={data.forecast} machines={machines} />
          </Card>
        )}

        {upcoming.length > 0 ? (
          <View style={{ gap: space(3) }}>
            <Label>Upcoming & running · {upcoming.length}</Label>
            {upcoming.map((b) => {
              const meta = statusMeta[b.status] ?? statusMeta.scheduled!;
              return (
                <Tap key={b.id} onPress={() => router.push(`/batch/${b.id}`)}>
                  <Card style={{ gap: space(2), padding: space(4) }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={[type.h2, { flexShrink: 1 }]} numberOfLines={1}>
                        {b.customerRef}
                      </Text>
                      <StatusPill tint={meta.tint} dim={meta.dim} label={meta.label} compact />
                    </View>
                    <Text style={type.small}>
                      {fmtTime(b.plannedStart)} · {b.machineName} · {b.massKg} kg {fabricLabel[b.fabricClass] ?? b.fabricClass} ·{' '}
                      {programLabel[b.program] ?? b.program}
                      {b.isFirstWash ? ' · first wash' : ''}
                    </Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
                      <Text style={[type.numSmall, { color: b.burden?.value != null ? color.fibre : color.inkMuted }]}>
                        {b.burden?.value != null ? `≈ ${fmtMass(b.burden.value)} fibre` : 'fibre burden unavailable'}
                      </Text>
                      {b.burden ? <EvidenceBadge evidence={b.burden.evidence} compact /> : null}
                      {b.originalPlannedStart && b.originalPlannedStart !== b.plannedStart ? (
                        <Text style={[type.numSmall, { color: color.replay }]}>
                          moved from {fmtTime(b.originalPlannedStart)}
                        </Text>
                      ) : null}
                    </View>
                  </Card>
                </Tap>
              );
            })}
          </View>
        ) : null}

        {done.length > 0 ? (
          <View style={{ gap: space(3) }}>
            <Label>Completed · {done.length}</Label>
            {done.map((b) => (
              <Tap key={b.id} onPress={() => router.push(`/batch/${b.id}`)}>
                <Card tone="tinted" style={{ padding: space(4), opacity: 0.85 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={type.body} numberOfLines={1}>
                      {b.customerRef}
                    </Text>
                    <Text style={type.numSmall}>{fmtTime(b.plannedStart)}</Text>
                  </View>
                </Card>
              </Tap>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

import React, { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLedger, useShiftPulse } from '../../src/hooks/queries';
import { color, font, radius, space, type } from '../../src/theme';
import { Card, Label, StatusPill, Tap } from '../../src/components/core';
import { Hero, HeroStatusBar, Sheet } from '../../src/components/Hero';
import { ErrorState, LoadingState } from '../../src/components/states';
import { TAB_BAR_CLEARANCE } from '../../src/components/FloatingTabBar';
import { actionLabel, fmtDateTime, fmtL, fmtPct, fmtTime } from '../../src/format';

type Filter = 'all' | 'applied' | 'dismissed' | 'infeasible';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'applied', label: 'Applied' },
  { key: 'dismissed', label: 'Dismissed' },
  { key: 'infeasible', label: 'Infeasible' },
];

/**
 * Actions — where decisions are made and remembered. Hero shows risk now vs
 * risk after the proposed intervention; the sheet holds the open
 * recommendation and the audited decision history.
 */
export default function Actions() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const pulse = useShiftPulse();
  const ledger = useLedger();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');

  const history = useMemo(() => {
    const entries = (ledger.data?.entries ?? []).filter((e) =>
      ['recommendation.approved', 'recommendation.dismissed', 'schedule.applied', 'optimizer.infeasible', 'optimizer.failed'].includes(
        e.action,
      ),
    );
    const byFilter =
      filter === 'all'
        ? entries
        : entries.filter((e) =>
            filter === 'applied'
              ? e.action === 'schedule.applied' || e.action === 'recommendation.approved'
              : filter === 'dismissed'
                ? e.action === 'recommendation.dismissed'
                : e.action === 'optimizer.infeasible' || e.action === 'optimizer.failed',
          );
    const q = query.trim().toLowerCase();
    if (!q) return byFilter;
    return byFilter.filter(
      (e) =>
        (actionLabel[e.action] ?? e.action).toLowerCase().includes(q) ||
        JSON.stringify(e.detail).toLowerCase().includes(q) ||
        e.actorName.toLowerCase().includes(q),
    );
  }, [ledger.data, filter, query]);

  if (pulse.isLoading) return <LoadingState message="Loading open recommendations and the decision ledger…" full />;
  if (pulse.error || !pulse.data) return <ErrorState error={pulse.error} onRetry={pulse.refetch} full />;

  const data = pulse.data;
  const f = data.forecast;
  const rec = data.recommendation;
  const open = rec && (rec.status === 'proposed' || rec.status === 'infeasible') ? rec : null;

  const bypassNow = f.totals.bypassL;
  const projected =
    open?.status === 'proposed' && open.expectedPeakReductionPct != null
      ? bypassNow * (1 - open.expectedPeakReductionPct / 100)
      : null;

  return (
    <View style={{ flex: 1, backgroundColor: color.page }}>
      <HeroStatusBar />
      <ScrollView
        contentContainerStyle={{ paddingBottom: TAB_BAR_CLEARANCE }}
        refreshControl={
          <RefreshControl refreshing={pulse.isRefetching} onRefresh={() => { pulse.refetch(); ledger.refetch(); }} tintColor={color.onDark} />
        }
      >
        {/* ------------------------------------------------------------ hero */}
        <Hero source={require('../../assets/heroes/hero-drops.jpg')} height={Math.max(280, height * 0.32)} strength="dark">
          <View style={{ flex: 1, paddingTop: insets.top + space(2), paddingHorizontal: space(5) }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingRight: space(14) }}>
              <Text style={{ fontFamily: font.display, fontSize: 22, color: color.onDark }}>Actions</Text>
              <StatusPill
                onDark
                tint={open ? (open.status === 'proposed' ? color.warning : color.serious) : color.good}
                label={open ? (open.status === 'proposed' ? '1 open' : 'needs decision') : 'Nothing open'}
                compact
              />
            </View>
            <View
              style={{
                flex: 1,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: space(4),
                paddingBottom: space(8),
              }}
            >
              <GlassDisc
                label="Projected bypass"
                value={fmtL(bypassNow)}
                tint={bypassNow > 0 ? color.critical : color.good}
                size={132}
              />
              {projected != null ? (
                <>
                  <MaterialCommunityIcons name="arrow-right" size={22} color={color.onDarkDim} />
                  <GlassDisc label="After approval*" value={fmtL(projected)} tint={color.good} size={112} />
                </>
              ) : null}
            </View>
            {projected != null ? (
              <Text style={{ fontFamily: font.medium, fontSize: 11, color: color.onDarkDim, textAlign: 'center', marginBottom: space(3), marginTop: -space(6) }}>
                *expected — the optimizer re-runs on live state when you approve
              </Text>
            ) : null}
          </View>
        </Hero>

        {/* ----------------------------------------------------------- sheet */}
        <Sheet style={{ paddingHorizontal: space(5), paddingTop: space(6), gap: space(4) }}>
          {/* open recommendation */}
          {open ? (
            <Tap onPress={() => router.push(`/recommendation/${open.id}`)} haptic="medium">
              <Card
                style={{
                  gap: space(2),
                  borderWidth: 1.5,
                  borderColor: open.status === 'proposed' ? color.green : color.warning,
                }}
              >
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Label style={{ color: open.status === 'proposed' ? color.green : color.warning }}>
                    {open.status === 'proposed' ? 'Awaiting manager approval' : 'No feasible reschedule'}
                  </Label>
                  <MaterialCommunityIcons name="arrow-top-right" size={18} color={color.inkSecondary} />
                </View>
                <Text style={type.h1}>{open.title}</Text>
                <Text style={type.small} numberOfLines={3}>
                  {open.rationale}
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(4), marginTop: space(1), rowGap: space(1) }}>
                  <Fact icon="clock-outline" text={`Peak ${fmtTime(open.peakWindowStart)}–${fmtTime(open.peakWindowEnd)}`} />
                  {open.status === 'proposed' ? (
                    <>
                      <Fact icon="swap-horizontal" text={`${open.proposedMoves.length} moves`} />
                      {open.expectedPeakReductionPct != null ? (
                        <Fact icon="trending-down" text={`−${fmtPct(open.expectedPeakReductionPct)} bypass`} good />
                      ) : null}
                    </>
                  ) : (
                    <Fact icon="alert-octagon-outline" text="Constraints pin the drivers" />
                  )}
                </View>
              </Card>
            </Tap>
          ) : (
            <Card tone="tinted" style={{ flexDirection: 'row', gap: space(3), alignItems: 'center' }}>
              <MaterialCommunityIcons name="check-circle-outline" size={26} color={color.good} />
              <View style={{ flex: 1 }}>
                <Text style={type.h2}>No action needed right now</Text>
                <Text style={type.small}>
                  The schedule stays within treatment capacity. New recommendations appear here the moment the forecast
                  projects a bypass.
                </Text>
              </View>
            </Card>
          )}

          {/* history controls */}
          <View style={{ gap: space(3) }}>
            <Label>Decision history</Label>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: space(2),
                backgroundColor: color.sheet,
                borderRadius: radius.pill,
                paddingHorizontal: space(4),
                minHeight: 46,
                borderWidth: 1,
                borderColor: color.hairline,
              }}
            >
              <MaterialCommunityIcons name="magnify" size={18} color={color.inkMuted} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search decisions…"
                placeholderTextColor={color.inkMuted}
                style={{ flex: 1, fontFamily: font.medium, fontSize: 14, color: color.ink, paddingVertical: 10 }}
                accessibilityLabel="Search decisions"
              />
            </View>
            <View style={{ flexDirection: 'row', gap: space(2) }}>
              {FILTERS.map((fl) => {
                const active = filter === fl.key;
                return (
                  <Tap key={fl.key} onPress={() => setFilter(fl.key)} haptic="none">
                    <View
                      style={{
                        backgroundColor: active ? color.forest : color.sheet,
                        borderRadius: radius.pill,
                        paddingHorizontal: space(4),
                        paddingVertical: space(2),
                        borderWidth: 1,
                        borderColor: active ? color.forest : color.hairline,
                      }}
                    >
                      <Text style={{ fontFamily: font.semibold, fontSize: 13, color: active ? color.onDark : color.inkSecondary }}>
                        {fl.label}
                      </Text>
                    </View>
                  </Tap>
                );
              })}
            </View>
          </View>

          {/* history list */}
          {ledger.isLoading ? (
            <LoadingState message="Verifying the ledger hash chain…" />
          ) : ledger.error ? (
            <ErrorState error={ledger.error} onRetry={ledger.refetch} />
          ) : history.length === 0 ? (
            <Card tone="tinted">
              <Text style={type.small}>
                {query || filter !== 'all'
                  ? 'No decisions match this filter.'
                  : 'No decisions recorded yet. Approvals, dismissals, and optimizer outcomes land here, hash-chained.'}
              </Text>
            </Card>
          ) : (
            <View style={{ gap: space(3) }}>
              {history.map((e) => (
                <Card key={e.id} style={{ padding: space(4), gap: space(1) }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
                    <MaterialCommunityIcons
                      name={
                        e.action === 'schedule.applied'
                          ? 'swap-horizontal'
                          : e.action === 'recommendation.approved'
                            ? 'check-decagram'
                            : e.action === 'recommendation.dismissed'
                              ? 'close-circle-outline'
                              : 'alert-octagon-outline'
                      }
                      size={17}
                      color={
                        e.action.includes('infeasible') || e.action.includes('failed') ? color.warning : color.green
                      }
                    />
                    <Text style={[type.h2, { flex: 1 }]} numberOfLines={1}>
                      {actionLabel[e.action] ?? e.action}
                    </Text>
                    <Text style={type.numSmall}>#{e.seq}</Text>
                  </View>
                  <Text style={type.small}>
                    {e.actorName} · {fmtDateTime(e.at)}
                  </Text>
                  {e.action === 'schedule.applied' ? (
                    <Text style={type.small}>
                      bypass {fmtL(e.detail.objectiveBeforeL as number)} → {fmtL(e.detail.objectiveAfterL as number)} ·{' '}
                      {(e.detail.moves as unknown[]).length} move{(e.detail.moves as unknown[]).length === 1 ? '' : 's'}
                    </Text>
                  ) : null}
                </Card>
              ))}
              {ledger.data ? (
                <Tap onPress={() => router.push('/ledger')} haptic="none">
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 40 }}>
                    <MaterialCommunityIcons
                      name={ledger.data.chain.intact ? 'shield-check-outline' : 'shield-alert'}
                      size={15}
                      color={ledger.data.chain.intact ? color.green : color.critical}
                    />
                    <Text style={[type.small, { color: color.green, fontFamily: font.semibold }]}>
                      Full ledger · chain {ledger.data.chain.intact ? 'verified' : 'BROKEN'} · {ledger.data.chain.entries} entries
                    </Text>
                  </View>
                </Tap>
              ) : null}
            </View>
          )}
        </Sheet>
      </ScrollView>
    </View>
  );
}

function GlassDisc({ label, value, tint, size }: { label: string; value: string; tint: string; size: number }) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: 'rgba(255,255,255,0.13)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.28)',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 3,
      }}
    >
      <Text style={{ fontFamily: font.medium, fontSize: 11, color: color.onDarkDim, textAlign: 'center', paddingHorizontal: 8 }}>
        {label}
      </Text>
      <Text style={{ fontFamily: font.hero, fontSize: size * 0.19, color: color.onDark }}>{value}</Text>
      <View style={{ width: 24, height: 3.5, borderRadius: 2, backgroundColor: tint }} />
    </View>
  );
}

function Fact({ icon, text, good }: { icon: keyof typeof MaterialCommunityIcons.glyphMap; text: string; good?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <MaterialCommunityIcons name={icon} size={13} color={good ? color.good : color.inkMuted} />
      <Text style={[type.numSmall, good ? { color: color.good } : null]}>{text}</Text>
    </View>
  );
}

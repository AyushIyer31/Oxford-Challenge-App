import React, { useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLabReview, useLedger, useReplayControl, useSystem } from '../../src/hooks/queries';
import { useAuth } from '../../src/state/AuthContext';
import { color, font, radius, space, type } from '../../src/theme';
import { Button, Card, Hairline, KV, Label, StatusPill, Tap } from '../../src/components/core';
import { ErrorState, LoadingState } from '../../src/components/states';
import { ReplayBanner } from '../../src/components/ReplayBanner';
import { TAB_BAR_CLEARANCE } from '../../src/components/FloatingTabBar';
import { fmtAge, fmtDateTime, shortHash } from '../../src/format';
import { ApiError } from '../../src/api/client';

/** More — pilot live data, samples, audit, and session. */
export default function More() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const { data, isLoading, error, refetch, isRefetching } = useSystem();
  const ledger = useLedger();
  const replayCtl = useReplayControl();
  const labReview = useLabReview();
  const [actionError, setActionError] = useState<string | null>(null);

  if (isLoading) return <LoadingState message="Checking gateways, calibrations, and data sources…" full />;
  if (error || !data) return <ErrorState error={error} onRetry={refetch} full />;

  const canOperate = user?.role === 'manager' || user?.role === 'operator';
  const isManager = user?.role === 'manager';
  const paused = data.replay?.status === 'paused';

  const act = async (fn: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await fn();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Action failed.');
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.page }} edges={['top']}>
      <ScrollView
        contentContainerStyle={{ padding: space(5), gap: space(4), paddingBottom: TAB_BAR_CLEARANCE }}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={color.inkSecondary} />}
      >
        <Text style={type.title}>More</Text>

        {/* -------------------------------------------------- pilot replay */}
        <Card style={{ gap: space(3) }}>
          <Label>Pilot live data</Label>
          <ReplayBanner replay={data.replay} />
          {!data.replay ? (
            <>
              <Text style={type.small}>
                Replays stream a documented pilot dataset through the same ingestion, calculation, and audit pipeline
                as live telemetry — original values and timestamps preserved, clearly labelled.
              </Text>
              {data.availableDatasets.map((d) => (
                <View key={d.id} style={{ gap: space(2) }}>
                  <Hairline />
                  <Text style={type.h2}>{d.name}</Text>
                  <Text style={type.small}>{d.description}</Text>
                  <Text style={type.micro}>
                    {d.eventCount} EVENTS · {fmtDateTime(d.datasetStart)} → {fmtDateTime(d.datasetEnd)} · SHA-256{' '}
                    {shortHash(d.checksum)}
                  </Text>
                  <Text style={[type.small, { color: color.inkMuted }]}>{d.origin}</Text>
                  <Button
                    title="Start replay"
                    onPress={() => act(() => replayCtl.start.mutateAsync({ datasetId: d.id }))}
                    pending={replayCtl.start.isPending}
                    subtitle="Starting replay…"
                    disabled={!canOperate}
                  />
                  <Text style={type.micro}>
                    LIVE-PACED · TIMESTAMPS MAP 1:1 SO CAPACITY PHYSICS STAY TRUE · ANCHORED JUST BEFORE THE PEAK
                  </Text>
                </View>
              ))}
              {!canOperate ? (
                <Text style={type.small}>Starting a replay requires the operator or manager role.</Text>
              ) : null}
            </>
          ) : (
            <View style={{ flexDirection: 'row', gap: space(3) }}>
              <View style={{ flex: 1 }}>
                <Button
                  title={paused ? 'Paused' : 'Pause'}
                  kind="secondary"
                  onPress={() => act(() => replayCtl.pause.mutateAsync())}
                  pending={replayCtl.pause.isPending}
                  disabled={!canOperate || Boolean(paused)}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  title="Stop"
                  kind="destructive"
                  onPress={() => act(() => replayCtl.stop.mutateAsync())}
                  pending={replayCtl.stop.isPending}
                  disabled={!canOperate}
                />
              </View>
            </View>
          )}
          {actionError ? <Text style={[type.small, { color: color.critical }]}>{actionError}</Text> : null}
        </Card>

        {/* ---------------------------------------------------- audit link */}
        <Tap onPress={() => router.push('/ledger')}>
          <Card tone="forest" style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
            <MaterialCommunityIcons
              name={ledger.data?.chain.intact === false ? 'shield-alert' : 'shield-check-outline'}
              size={26}
              color={ledger.data?.chain.intact === false ? '#FFB4A8' : color.sage}
            />
            <View style={{ flex: 1 }}>
              <Text style={[type.h2, { color: color.onDark }]}>Action Ledger</Text>
              <Text style={[type.small, { color: color.onDarkDim }]}>
                {ledger.data
                  ? `Hash chain ${ledger.data.chain.intact ? 'verified' : 'BROKEN'} · ${ledger.data.chain.entries} entries`
                  : 'Append-only, hash-chained decision record'}
              </Text>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={22} color={color.sage} />
          </Card>
        </Tap>

        {/* ---------------------------------------------------- gateways */}
        <Card style={{ gap: space(3) }}>
          <Label>Industrial gateways</Label>
          {data.gateways.map((g, i) => (
            <View key={g.id} style={{ gap: 3 }}>
              {i > 0 ? <Hairline style={{ marginVertical: space(2) }} /> : null}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={type.body}>{g.name}</Text>
                <StatusPill
                  tint={g.status === 'online' ? color.good : color.critical}
                  dim={g.status === 'online' ? color.goodDim : color.criticalDim}
                  label={g.status}
                  compact
                />
              </View>
              <Text style={type.numSmall}>
                last seen {fmtAge(g.lastSeenAt)}
                {g.calibration
                  ? g.calibration.expired
                    ? ' · CALIBRATION EXPIRED'
                    : ` · calibrated until ${fmtDateTime(g.calibration.expiresAt)}`
                  : ' · no calibration on file'}
              </Text>
              {g.calibration?.expired ? (
                <Text style={[type.small, { color: color.warning }]}>
                  Readings from this gateway are flagged out-of-calibration and excluded from verified reporting.
                </Text>
              ) : null}
            </View>
          ))}
        </Card>

        {/* -------------------------------------------------- lab samples */}
        <Card style={{ gap: space(3) }}>
          <Label>Laboratory samples</Label>
          {data.labs.length === 0 ? (
            <Text style={type.small}>
              No laboratory results yet. Filter-mass analyses of influent/effluent samples validate the membrane's
              capture efficiency — until then it remains an assumption, and the app says so.
            </Text>
          ) : (
            data.labs.map((l, i) => (
              <View key={l.id} style={{ gap: space(2) }}>
                {i > 0 ? <Hairline style={{ marginVertical: space(1) }} /> : null}
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={type.body}>
                    {l.samplePoint} · {l.value} {l.unit}
                  </Text>
                  <StatusPill
                    tint={l.status === 'approved' ? color.good : l.status === 'rejected' ? color.critical : color.warning}
                    dim={l.status === 'approved' ? color.goodDim : l.status === 'rejected' ? color.criticalDim : color.warningDim}
                    label={l.status}
                    compact
                  />
                </View>
                <Text style={type.numSmall}>
                  sampled {fmtDateTime(l.sampledAt)} · {l.method}
                </Text>
                {l.rejectionReason ? (
                  <Text style={[type.small, { color: color.critical }]}>{l.rejectionReason}</Text>
                ) : null}
                {l.status === 'pending' && isManager ? (
                  <View style={{ flexDirection: 'row', gap: space(2) }}>
                    <View style={{ flex: 1 }}>
                      <Button
                        title="Approve"
                        onPress={() => act(() => labReview.mutateAsync({ labId: l.id, decision: 'approved' }))}
                        pending={labReview.isPending}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Button
                        title="Reject"
                        kind="destructive"
                        onPress={() =>
                          act(() =>
                            labReview.mutateAsync({ labId: l.id, decision: 'rejected', reason: 'Rejected from mobile review' }),
                          )
                        }
                        pending={labReview.isPending}
                      />
                    </View>
                  </View>
                ) : null}
              </View>
            ))
          )}
        </Card>

        {/* ------------------------------------------------ record counts */}
        <Card style={{ gap: 0 }}>
          <Label style={{ marginBottom: space(1) }}>Raw evidence store · append-only</Label>
          {data.recordCounts.map((r, i) => (
            <KV key={i} k={`${r.source} · ${r.kind}${r.quality !== 'ok' ? ` · ${r.quality}` : ''}`} v={String(r.n)} />
          ))}
        </Card>

        {/* ------------------------------------------------------- session */}
        <Card style={{ gap: space(3) }}>
          <Label>Session</Label>
          <KV k="Signed in as" v={`${user?.name} (${user?.role})`} />
          <Button title="Sign out" kind="secondary" onPress={logout} />
        </Card>

        <View style={{ alignItems: 'center', gap: 3 }}>
          <MaterialCommunityIcons name="water-check-outline" size={18} color={color.inkMuted} />
          <Text style={type.micro}>SYMBIOOS · MICROPLASTIC DEMAND RESPONSE</Text>
          <Text style={[type.micro, { fontSize: 9 }]}>HERO PHOTOGRAPHY © SHADOWMELD PHOTOGRAPHY · CC BY-SA 4.0 · WIKIMEDIA COMMONS</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

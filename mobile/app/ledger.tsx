import React from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLedger } from '../../src/hooks/queries';
import { color, space, type } from '../../src/theme';
import { Card, Label, StatusPill } from '../../src/components/core';
import { EmptyState, ErrorState, LoadingState } from '../../src/components/states';
import { actionLabel, fmtDateTime, fmtDurationMs, fmtL, shortHash } from '../../src/format';

const actionIcon: Record<string, keyof typeof MaterialCommunityIcons.glyphMap> = {
  'recommendation.approved': 'check-decagram',
  'recommendation.dismissed': 'close-circle-outline',
  'schedule.applied': 'swap-horizontal',
  'optimizer.infeasible': 'alert-octagon-outline',
  'optimizer.failed': 'alert-octagon',
  'replay.started': 'history',
  'replay.paused': 'pause-circle-outline',
  'replay.stopped': 'stop-circle-outline',
  'lab.approved': 'flask-outline',
  'lab.rejected': 'flask-empty-off-outline',
  'import.production': 'database-import-outline',
};

/** Append-only, hash-chained record of every operational decision. */
export default function Ledger() {
  const { data, isLoading, error, refetch, isRefetching } = useLedger();

  if (isLoading)
    return (
      <Screen>
        <LoadingState message="Verifying the ledger hash chain…" />
      </Screen>
    );
  if (error || !data)
    return (
      <Screen>
        <ErrorState error={error} onRetry={refetch} />
      </Screen>
    );

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ padding: space(4), gap: space(3), paddingBottom: space(8) }}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={color.inkSecondary} />}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={type.h1}>Action Ledger</Text>
          <StatusPill
            tint={data.chain.intact ? color.good : color.critical}
            dim={data.chain.intact ? color.goodDim : color.criticalDim}
            label={data.chain.intact ? `Chain intact · ${data.chain.entries}` : `BROKEN at #${data.chain.brokenAtSeq}`}
            compact
          />
        </View>
        <Text style={type.small}>
          Every decision is appended with a hash covering the previous entry — history cannot be silently rewritten.
        </Text>

        {data.entries.length === 0 ? (
          <EmptyState
            title="No actions recorded yet"
            body="Approvals, dismissals, schedule changes, imports, and replay controls will appear here as they happen."
          />
        ) : (
          data.entries.map((e) => (
            <Card key={e.id} style={{ gap: space(1) }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
                <MaterialCommunityIcons
                  name={actionIcon[e.action] ?? 'circle-medium'}
                  size={18}
                  color={e.action.includes('infeasible') || e.action.includes('failed') ? color.warning : color.inkSecondary}
                />
                <Text style={[type.h2, { flex: 1 }]} numberOfLines={1}>
                  {actionLabel[e.action] ?? e.action}
                </Text>
              </View>
              <Text style={type.small}>
                {e.actorName} · {fmtDateTime(e.at)}
              </Text>
              <LedgerDetail action={e.action} detail={e.detail} />
              <Text style={type.micro}>
                #{e.seq} · {shortHash(e.hash)}
              </Text>
            </Card>
          ))
        )}
      </ScrollView>
    </Screen>
  );
}

function LedgerDetail({ action, detail }: { action: string; detail: Record<string, unknown> }) {
  if (action === 'schedule.applied') {
    const moves = (detail.moves as { batchId: string }[]) ?? [];
    return (
      <Text style={type.small}>
        {moves.length} move{moves.length === 1 ? '' : 's'} · bypass {fmtL(detail.objectiveBeforeL as number)} →{' '}
        {fmtL(detail.objectiveAfterL as number)} · optimizer {fmtDurationMs(detail.optimizerDurationMs as number)}
      </Text>
    );
  }
  if (action === 'optimizer.infeasible' || action === 'optimizer.failed') {
    const reasons = (detail.reasons as string[]) ?? [];
    return (
      <View>
        {reasons.slice(0, 3).map((r, i) => (
          <Text key={i} style={[type.small, { color: color.warning }]}>
            · {r}
          </Text>
        ))}
      </View>
    );
  }
  if (action === 'import.production') {
    return (
      <Text style={type.small}>
        {String(detail.accepted)} accepted / {String(detail.submitted)} submitted
        {Number(detail.duplicates) > 0 ? ` · ${String(detail.duplicates)} duplicates discarded` : ''}
        {Number(detail.rejected) > 0 ? ` · ${String(detail.rejected)} rejected` : ''}
      </Text>
    );
  }
  if (action === 'lab.approved' || action === 'lab.rejected') {
    return (
      <Text style={type.small}>
        {String(detail.samplePoint)} sample · {String(detail.value)} {String(detail.unit)}
        {detail.reason ? ` · ${String(detail.reason)}` : ''}
      </Text>
    );
  }
  if (action === 'recommendation.approved' && detail.title) {
    return <Text style={type.small}>{String(detail.title)}</Text>;
  }
  return null;
}

function Screen({ children }: { children: React.ReactNode }) {
  return <SafeAreaView style={{ flex: 1, backgroundColor: color.page }} edges={['top']}>{children}</SafeAreaView>;
}

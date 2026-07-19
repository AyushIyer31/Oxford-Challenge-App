import React, { useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import {
  useApproveRecommendation,
  useDismissRecommendation,
  useShiftPulse,
} from '../../src/hooks/queries';
import { useAuth } from '../../src/state/AuthContext';
import { ApiError } from '../../src/api/client';
import { color, radius, space, type } from '../../src/theme';
import { Button, Card, Hairline, KV, Label, Tap } from '../../src/components/core';
import { ErrorState, LoadingState } from '../../src/components/states';
import { fmtDurationMs, fmtL, fmtMass, fmtPct, fmtTime } from '../../src/format';
import type { ApproveResponse } from '../../src/api/types';

/**
 * The decision screen. Shows exactly what will change and why, then sends the
 * approval to the real backend: optimizer run → schedule applied → risk
 * recalculated → ledger entry. Success renders only from the returned result.
 */
export default function RecommendationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const { data, isLoading, error, refetch } = useShiftPulse();
  const approve = useApproveRecommendation();
  const dismiss = useDismissRecommendation();
  const [result, setResult] = useState<(ApproveResponse & { roundTripMs: number }) | null>(null);
  const [failure, setFailure] = useState<{ title: string; detail: string; reasons?: string[] } | null>(null);

  const rec = useMemo(() => {
    if (result?.recommendation?.id === id) return result.recommendation;
    return data?.recommendation?.id === id ? data.recommendation : null;
  }, [data, id, result]);

  const driverBatches = useMemo(() => {
    if (!data || !rec) return [];
    return rec.driverBatchIds.map((bid) => data.batches.find((b) => b.id === bid)).filter(Boolean);
  }, [data, rec]);

  const batchName = (bid: string) => data?.batches.find((b) => b.id === bid)?.customerRef ?? bid;

  if (isLoading) return <LoadingState message="Loading the recommendation…" />;
  if (error && !data) return <ErrorState error={error} onRetry={refetch} />;

  // After approval the recommendation leaves 'proposed'; show the outcome.
  if (result) {
    const run = result.optimizerRun;
    return (
      <ScrollView contentContainerStyle={{ padding: space(4), gap: space(3), paddingBottom: space(8) }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
          <MaterialCommunityIcons name="check-decagram" size={26} color={color.good} />
          <Text style={type.h1}>Schedule applied</Text>
        </View>
        <Text style={type.bodySecondary}>
          The backend ran the scheduling optimizer, applied {run.moves.length} move{run.moves.length === 1 ? '' : 's'},
          recalculated capacity risk, and recorded the decision in the Action Ledger.
        </Text>

        <Card tone="raised" style={{ gap: space(1) }}>
          <Label>Result</Label>
          <KV k="Optimizer status" v={run.status.toUpperCase()} />
          <KV k="Projected bypass before" v={fmtL(run.objectiveBefore)} vStyle={{ color: color.critical }} />
          <KV k="Projected bypass after" v={fmtL(run.objectiveAfter)} vStyle={{ color: run.objectiveAfter <= 0 ? color.good : color.warning }} />
          <KV k="Optimizer runtime" v={fmtDurationMs(run.durationMs)} />
          <KV k="Server round trip" v={fmtDurationMs(result.durationMs)} />
          <KV k="Client round trip" v={fmtDurationMs(result.roundTripMs)} />
        </Card>

        <Card style={{ gap: space(1) }}>
          <Label>Applied moves</Label>
          {run.moves.map((m) => (
            <View key={m.batchId} style={{ paddingVertical: space(1.5) }}>
              <Text style={type.body} numberOfLines={1}>
                {batchName(m.batchId)}
              </Text>
              <Text style={type.numSmall}>
                {fmtTime(m.fromStart)} → {fmtTime(m.toStart)}
              </Text>
            </View>
          ))}
        </Card>

        <Button title="Back to Shift Pulse" onPress={() => router.dismissAll()} />
      </ScrollView>
    );
  }

  if (!rec) {
    return (
      <ScrollView contentContainerStyle={{ padding: space(4), gap: space(3) }}>
        <Text style={type.h2}>This recommendation is no longer open</Text>
        <Text style={type.bodySecondary}>
          It was decided, superseded by a newer forecast, or resolved by a schedule change. The Action Ledger holds the
          full history.
        </Text>
        <Button title="Back" kind="secondary" onPress={() => router.back()} />
      </ScrollView>
    );
  }

  const proposed = rec.status === 'proposed';
  const isManager = user?.role === 'manager';

  const onApprove = async () => {
    setFailure(null);
    try {
      const res = await approve.mutateAsync(rec.id);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setResult(res);
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      if (err instanceof ApiError && (err.code === 'optimizer_infeasible' || err.code === 'optimizer_failed')) {
        const body = err.body as { optimizerRun?: { infeasibleReasons?: string[] } } | undefined;
        setFailure({
          title: err.code === 'optimizer_failed' ? 'Optimizer failed' : 'No feasible schedule now',
          detail: err.message,
          reasons: body?.optimizerRun?.infeasibleReasons,
        });
      } else if (err instanceof ApiError && err.status === 403) {
        setFailure({ title: 'Not permitted', detail: err.message });
      } else if (err instanceof ApiError && err.status === 409) {
        setFailure({ title: 'Already decided', detail: err.message });
      } else {
        setFailure({
          title: 'Approval did not complete',
          detail:
            err instanceof ApiError && err.status === 0
              ? `${err.message} No schedule change was confirmed — nothing is shown as applied until the backend confirms it.`
              : (err as Error).message,
        });
      }
    }
  };

  return (
    <ScrollView contentContainerStyle={{ padding: space(4), gap: space(3), paddingBottom: space(8) }}>
      <Text style={type.h1}>{rec.title}</Text>
      <Text style={type.small}>
        Proposed {fmtTime(rec.createdAt)} · peak window {fmtTime(rec.peakWindowStart)}–{fmtTime(rec.peakWindowEnd)}
      </Text>

      <Card style={{ gap: space(1) }}>
        <Label>Why</Label>
        <Text style={type.body}>{rec.rationale}</Text>
        <Tap onPress={() => router.push(`/evidence/${rec.riskCalculationId}`)}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32, marginTop: space(1) }}>
            <MaterialCommunityIcons name="file-search-outline" size={16} color={color.water} />
            <Text style={[type.small, { color: color.water }]}>View the capacity-risk evidence chain</Text>
          </View>
        </Tap>
      </Card>

      {proposed ? (
        <Card style={{ gap: space(1) }}>
          <Label>Proposed moves · sketch</Label>
          {rec.proposedMoves.map((m) => (
            <View key={m.batchId} style={{ paddingVertical: space(1.5) }}>
              <Text style={type.body} numberOfLines={1}>
                {batchName(m.batchId)}
              </Text>
              <Text style={type.numSmall}>
                {fmtTime(m.fromStart)} → {fmtTime(m.toStart)} · within its delivery window
              </Text>
            </View>
          ))}
          {rec.expectedPeakReductionPct != null ? (
            <>
              <Hairline />
              <KV k="Expected bypass reduction" v={fmtPct(rec.expectedPeakReductionPct)} vStyle={{ color: color.good }} />
            </>
          ) : null}
          <Text style={[type.micro, { marginTop: space(1) }]}>
            ON APPROVAL THE OPTIMIZER RE-RUNS AGAINST LIVE STATE — FINAL MOVES MAY DIFFER OR PROVE INFEASIBLE
          </Text>
        </Card>
      ) : (
        <Card style={{ gap: space(1), borderColor: color.warning, borderWidth: 1 }}>
          <Label style={{ color: color.warning }}>Infeasible</Label>
          <Text style={type.body}>{rec.rationale}</Text>
          <Text style={type.small}>
            SymbioOS will not invent a schedule that violates delivery deadlines or machine availability. Options:
            renegotiate a delivery window, hold a batch, or accept the bypass and log it.
          </Text>
        </Card>
      )}

      {driverBatches.length > 0 ? (
        <Card style={{ gap: space(1) }}>
          <Label>Peak drivers</Label>
          {driverBatches.map((b) => (
            <Tap key={b!.id} onPress={() => router.push(`/batch/${b!.id}`)}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 36 }}>
                <Text style={type.body} numberOfLines={1}>
                  {b!.customerRef}
                </Text>
                <Text style={type.numSmall}>
                  {b!.burden?.value != null ? fmtMass(b!.burden.value) : '—'} · {fmtTime(b!.plannedStart)}
                </Text>
              </View>
            </Tap>
          ))}
        </Card>
      ) : null}

      {failure ? (
        <Card style={{ borderColor: color.critical, borderWidth: 1, gap: space(1) }}>
          <Label style={{ color: color.critical }}>{failure.title}</Label>
          <Text style={type.body}>{failure.detail}</Text>
          {failure.reasons?.map((r, i) => (
            <Text key={i} style={type.small}>
              · {r}
            </Text>
          ))}
        </Card>
      ) : null}

      {proposed ? (
        <View style={{ gap: space(2) }}>
          {!isManager ? (
            <View style={{ backgroundColor: color.overlay, borderRadius: radius.md, padding: space(3) }}>
              <Text style={type.small}>
                Approval requires the manager role. You are signed in as {user?.role}. The backend enforces this
                server-side as well.
              </Text>
            </View>
          ) : null}
          <Button
            title="Approve & run optimizer"
            onPress={onApprove}
            pending={approve.isPending}
            subtitle="Running the scheduling optimizer…"
            disabled={!isManager}
          />
          <Button
            title="Dismiss"
            kind="secondary"
            onPress={async () => {
              try {
                await dismiss.mutateAsync({ recId: rec.id, reason: 'Dismissed by manager from mobile' });
                router.back();
              } catch {
                // surfaced via query refetch; recommendation may already be decided
                refetch();
              }
            }}
            pending={dismiss.isPending}
            disabled={!isManager}
          />
        </View>
      ) : null}
    </ScrollView>
  );
}

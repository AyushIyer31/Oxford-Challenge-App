import React from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useBatch } from '../../src/hooks/queries';
import { color, space, type } from '../../src/theme';
import { Card, Hairline, KV, Label, StatusPill } from '../../src/components/core';
import { SourcedNumber } from '../../src/components/SourcedNumber';
import { ErrorState, LoadingState } from '../../src/components/states';
import { fabricLabel, fmtDateTime, fmtL, fmtMass, fmtTime, programLabel } from '../../src/format';

export default function BatchDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, isLoading, error, refetch } = useBatch(id);

  if (isLoading) return <LoadingState message="Loading batch and its provenance…" />;
  if (error || !data) return <ErrorState error={error} onRetry={refetch} />;

  const b = data.batch;
  const src = data.sourceRecord as
    | { id: string; source: string; kind: string; recorded_at: string; received_at: string; original_timestamp: string | null; quality: string }
    | null;

  return (
    <ScrollView contentContainerStyle={{ padding: space(4), gap: space(3), paddingBottom: space(8) }}>
      <View style={{ gap: space(1) }}>
        <Text style={type.h1}>{b.customerRef}</Text>
        <StatusPill tint={b.status === 'running' ? color.water : b.status === 'completed' ? color.good : color.inkSecondary} label={b.status} compact />
      </View>

      <Card style={{ gap: 0 }}>
        <Label style={{ marginBottom: space(1) }}>Production record</Label>
        <KV k="Fabric" v={fabricLabel[b.fabricClass] ?? b.fabricClass} />
        <KV k="Load" v={`${b.massKg} kg`} />
        <KV k="Program" v={`${programLabel[b.program] ?? b.program} · ${b.programDurationMin} min`} />
        <KV k="First wash" v={b.isFirstWash ? 'Yes — elevated shedding' : 'No'} />
        <KV k="Machine" v={b.machineName} />
        <Hairline />
        <KV k="Planned start" v={fmtTime(b.plannedStart)} />
        {b.originalPlannedStart && b.originalPlannedStart !== b.plannedStart ? (
          <KV k="Original start" v={fmtTime(b.originalPlannedStart)} vStyle={{ color: color.replay }} />
        ) : null}
        <KV k="Allowed window" v={`${fmtTime(b.earliestStart)} – ${fmtTime(b.latestStart)}`} />
      </Card>

      <Card>
        {b.burden ? (
          <SourcedNumber sv={b.burden} format={fmtMass} label="Predicted fibre release" big />
        ) : (
          <View style={{ gap: space(1) }}>
            <Label>Predicted fibre release</Label>
            <Text style={type.body}>Not yet computed.</Text>
          </View>
        )}
        {b.burden?.calculationId ? (
          <Text style={[type.micro, { marginTop: space(2) }]}>TAP THE VALUE FOR THE FULL EVIDENCE CHAIN</Text>
        ) : null}
      </Card>

      <Card style={{ gap: space(1) }}>
        <Label>Drain events</Label>
        {b.drainEvents.length === 0 ? (
          <Text style={type.bodySecondary}>No drain events fall inside the current forecast horizon.</Text>
        ) : (
          b.drainEvents.map((d, i) => (
            <View key={i} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: space(1) }}>
              <Text style={type.body}>{fmtTime(d.at)}</Text>
              <Text style={type.numSmall}>
                {fmtL(d.waterL)} · {b.burden?.value != null ? `${fmtMass(b.burden.value * d.fibreShare)} fibre` : `${Math.round(d.fibreShare * 100)}% of burden`}
              </Text>
            </View>
          ))
        )}
      </Card>

      {src ? (
        <Card style={{ gap: 0 }}>
          <Label style={{ marginBottom: space(1) }}>Source record</Label>
          <KV k="Origin" v={src.source === 'replay' ? 'Pilot dataset replay' : src.source} />
          <KV k="Kind" v={src.kind} />
          <KV k="Recorded" v={fmtDateTime(src.recorded_at)} />
          <KV k="Ingested" v={fmtDateTime(src.received_at)} />
          {src.original_timestamp ? (
            <KV k="Original dataset time" v={fmtDateTime(src.original_timestamp)} vStyle={{ color: color.replay }} />
          ) : null}
          <KV k="Quality" v={src.quality} />
          <Text style={[type.micro, { marginTop: space(2) }]}>RAW RECORDS ARE APPEND-ONLY — THIS ENTRY CANNOT BE EDITED</Text>
        </Card>
      ) : null}
    </ScrollView>
  );
}

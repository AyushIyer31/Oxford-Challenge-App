import React from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEvidence } from '../../src/hooks/queries';
import { color, evidenceMeta, radius, space, type } from '../../src/theme';
import { Card, Hairline, KV, Label } from '../../src/components/core';
import { EvidenceBadge } from '../../src/components/SourcedNumber';
import { ErrorState, LoadingState } from '../../src/components/states';
import { fmtDateTime } from '../../src/format';

/**
 * The provenance chain: calculation → formula version → coefficient versions
 * (with citations) → raw source records. This screen is the argument that no
 * number in SymbioOS is invented.
 */
export default function Evidence() {
  const { calcId } = useLocalSearchParams<{ calcId: string }>();
  const { data, isLoading, error, refetch } = useEvidence(calcId);

  if (isLoading) return <LoadingState message="Tracing the evidence chain…" />;
  if (error || !data) return <ErrorState error={error} onRetry={refetch} />;

  const c = data.calculation;
  const meta = evidenceMeta[c.evidence] ?? evidenceMeta.unavailable!;

  return (
    <ScrollView contentContainerStyle={{ padding: space(4), gap: space(3), paddingBottom: space(8) }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
        <MaterialCommunityIcons name="source-branch" size={22} color={color.inkSecondary} />
        <Text style={type.h1}>Evidence chain</Text>
      </View>

      <Card tone="raised" style={{ gap: space(1) }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Label>Calculation</Label>
          <EvidenceBadge evidence={c.evidence} />
        </View>
        <Text style={{ fontFamily: 'IBMPlexMono_500Medium', fontSize: 24, color: color.ink }}>
          {c.value == null ? '— unavailable' : `${round(c.value)} ${c.unit}`}
        </Text>
        {c.low != null && c.high != null && c.low !== c.high ? (
          <Text style={type.numSmall}>
            engineering range {round(c.low)} – {round(c.high)} {c.unit}
          </Text>
        ) : null}
        {c.missingReason ? <Text style={[type.small, { color: color.warning }]}>{c.missingReason}</Text> : null}
        <Hairline />
        <KV k="Subject" v={`${c.subjectKind}`} />
        <KV k="Computed" v={fmtDateTime(c.computedAt)} />
        <KV k="Quality" v={c.quality} />
        <KV k="Evidence level" v={meta.label} />
        <Text style={[type.small, { marginTop: space(1) }]}>{meta.description}</Text>
      </Card>

      <Card style={{ gap: space(1) }}>
        <Label>Formula · {data.formula.name} v{data.formula.version}</Label>
        <Text style={type.body}>{data.formula.description}</Text>
        <View style={{ backgroundColor: color.page, borderRadius: radius.md, padding: space(3), marginTop: space(1) }}>
          <Text style={[type.numSmall, { color: color.inkSecondary }]}>{data.formula.definition}</Text>
        </View>
      </Card>

      {Object.keys(c.inputs).length > 0 ? (
        <Card style={{ gap: 0 }}>
          <Label style={{ marginBottom: space(1) }}>Inputs</Label>
          {Object.entries(c.inputs).map(([k, v]) => (
            <KV key={k} k={k.replaceAll('_', ' ')} v={displayInput(v)} />
          ))}
        </Card>
      ) : null}

      {data.coefficients.length > 0 ? (
        <Card style={{ gap: space(2) }}>
          <Label>Coefficients · versioned</Label>
          {data.coefficients.map((co) => (
            <View key={co.id} style={{ gap: 2 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={type.body}>
                  {co.family.replaceAll('_', ' ')} · {co.key.replaceAll('_', ' ')} v{co.version}
                </Text>
                <EvidenceBadge evidence={co.evidence} compact />
              </View>
              <Text style={type.num}>
                {co.value} {co.unit}{' '}
                <Text style={type.numSmall}>
                  [{co.low} – {co.high}]
                </Text>
              </Text>
              <Text style={type.small}>{co.citation}</Text>
              <Hairline style={{ marginVertical: space(2) }} />
            </View>
          ))}
        </Card>
      ) : null}

      {c.assumptions.length > 0 ? (
        <Card style={{ gap: space(1) }}>
          <Label>Documented assumptions</Label>
          {c.assumptions.map((a, i) => (
            <Text key={i} style={type.small}>
              · {a}
            </Text>
          ))}
        </Card>
      ) : null}

      <Card style={{ gap: space(2) }}>
        <Label>Raw source records · {data.sourceRecords.length}</Label>
        {data.sourceRecords.length === 0 ? (
          <Text style={type.bodySecondary}>
            This calculation used only configuration and coefficients — no telemetry records.
          </Text>
        ) : (
          data.sourceRecords.slice(0, 12).map((r) => (
            <View key={r.id} style={{ gap: 1 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={type.body}>
                  {r.kind.replaceAll('_', ' ')} · {r.source === 'replay' ? 'pilot replay' : r.source}
                </Text>
                <Text style={[type.numSmall, r.quality !== 'ok' ? { color: color.warning } : null]}>{r.quality}</Text>
              </View>
              <Text style={type.numSmall}>
                recorded {fmtDateTime(r.recorded_at)}
                {r.original_timestamp ? ` · dataset time ${fmtDateTime(r.original_timestamp)}` : ''}
              </Text>
              {r.quality_note ? <Text style={[type.small, { color: color.warning }]}>{r.quality_note}</Text> : null}
              <Hairline style={{ marginVertical: space(2) }} />
            </View>
          ))
        )}
        {data.sourceRecords.length > 12 ? (
          <Text style={type.micro}>+ {data.sourceRecords.length - 12} MORE RECORDS IN THE AUDIT STORE</Text>
        ) : null}
      </Card>
    </ScrollView>
  );
}

function round(v: number): string {
  return Math.abs(v) >= 100 ? Math.round(v).toLocaleString() : v.toFixed(1);
}

function displayInput(v: unknown): string {
  if (v == null) return '—';
  if (typeof v === 'number') return round(v);
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  if (Array.isArray(v)) return `${v.length} items`;
  return String(v);
}

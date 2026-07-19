import React from 'react';
import { Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useRouter } from 'expo-router';
import { color, evidenceMeta, radius, space, type } from '../theme';
import type { SourcedValue } from '../api/types';
import { fmtAge } from '../format';
import { Tap } from './core';

/**
 * Evidence badge: single letter + label tint. Every displayed number carries one.
 * Tapping navigates to the calculation's full provenance chain when available.
 */
export function EvidenceBadge({ evidence, compact }: { evidence: string; compact?: boolean }) {
  const meta = evidenceMeta[evidence] ?? evidenceMeta.unavailable!;
  return (
    <View
      accessibilityLabel={`Evidence: ${meta.label}`}
      style={{
        borderRadius: radius.sm,
        borderWidth: 1,
        borderColor: meta.tint,
        paddingHorizontal: compact ? 4 : 6,
        paddingVertical: compact ? 0 : 1,
      }}
    >
      <Text style={{ fontFamily: 'IBMPlexMono_500Medium', fontSize: compact ? 9 : 10, color: meta.tint }}>
        {compact ? meta.short : meta.label.toUpperCase()}
      </Text>
    </View>
  );
}

/**
 * A number with provenance: value, unit, evidence badge, engineering range,
 * staleness. `format` renders the numeric part. Tap-through to evidence.
 */
export function SourcedNumber({
  sv,
  format,
  label,
  big,
  style,
}: {
  sv: SourcedValue;
  format: (v: number) => string;
  label?: string;
  big?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const router = useRouter();
  const meta = evidenceMeta[sv.evidence] ?? evidenceMeta.unavailable!;
  const body = (
    <View style={style}>
      {label ? <Text style={[type.label, { marginBottom: space(1) }]}>{label}</Text> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2), flexWrap: 'wrap' }}>
        <Text
          style={
            big
              ? { fontFamily: 'Manrope_700Bold', fontSize: 27, lineHeight: 33, color: color.ink }
              : type.num
          }
        >
          {sv.value == null ? '—' : format(sv.value)}
        </Text>
        <EvidenceBadge evidence={sv.evidence} compact={!big} />
        {sv.stale ? (
          <View
            style={{
              backgroundColor: color.warningDim,
              borderRadius: radius.sm,
              paddingHorizontal: 5,
              paddingVertical: 1,
            }}
          >
            <Text style={{ fontFamily: 'IBMPlexMono_400Regular', fontSize: 10, color: color.warning }}>
              STALE · {fmtAge(sv.asOf)}
            </Text>
          </View>
        ) : null}
      </View>
      {sv.value != null && sv.range && sv.range.low !== sv.range.high ? (
        <Text style={[type.numSmall, { marginTop: 2 }]}>
          range {format(sv.range.low)} – {format(sv.range.high)}
        </Text>
      ) : null}
      {sv.value == null && sv.missing ? (
        <Text style={[type.small, { marginTop: 2, color: color.inkMuted }]}>{sv.missing.reason}</Text>
      ) : null}
    </View>
  );

  if (sv.calculationId) {
    return (
      <Tap
        onPress={() => router.push(`/evidence/${sv.calculationId}`)}
        accessibilityLabel={`${label ?? 'value'}: ${meta.label}. View evidence.`}
        haptic="light"
      >
        {body}
      </Tap>
    );
  }
  return body;
}

import React from 'react';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { color, radius, space, type } from '../theme';
import type { ReplayContext } from '../api/types';
import { fmtDateTime, fmtPct } from '../format';
import { Tap } from './core';

/**
 * Always-visible provenance chrome for replay mode: the judge (and the manager)
 * can never mistake a historical replay for live telemetry.
 */
export function ReplayBanner({ replay }: { replay: ReplayContext | null }) {
  const router = useRouter();
  if (!replay || !replay.dataset) return null;
  const paused = replay.status === 'paused';
  return (
    <Tap onPress={() => router.push('/(tabs)/system')} accessibilityLabel="Replay details" haptic="none">
      <View
        style={{
          backgroundColor: color.replayDim,
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: color.replay,
          paddingHorizontal: space(3),
          paddingVertical: space(2),
          gap: 2,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
          <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color.replay }} />
          <Text style={{ fontFamily: 'IBMPlexMono_500Medium', fontSize: 11, color: color.replay, letterSpacing: 0.8 }}>
            HISTORICAL REPLAY {paused ? '· PAUSED' : '· LIVE-PACED'}
            {replay.progress != null ? ` · ${fmtPct(replay.progress * 100)}` : ''}
          </Text>
        </View>
        <Text style={[type.small, { color: color.ink }]} numberOfLines={1}>
          {replay.dataset.name}
        </Text>
        <Text style={type.micro}>
          Original values & timestamps preserved · dataset day {fmtDateTime(replay.dataset.datasetStart)}
        </Text>
        {replay.divergenceNote ? (
          <Text style={[type.micro, { color: color.warning }]} numberOfLines={3}>
            {replay.divergenceNote}
          </Text>
        ) : null}
      </View>
    </Tap>
  );
}

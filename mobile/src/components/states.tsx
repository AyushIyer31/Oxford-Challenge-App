import React, { useEffect } from 'react';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { color, radius, space, type } from '../theme';
import { ApiError } from '../api/client';
import { Button, Card } from './core';

/** Shimmering placeholder block. */
export function Skeleton({ height, width, style }: { height: number; width?: number | `${number}%`; style?: object }) {
  const opacity = useSharedValue(0.45);
  useEffect(() => {
    opacity.value = withRepeat(withSequence(withTiming(1, { duration: 650 }), withTiming(0.45, { duration: 650 })), -1);
  }, [opacity]);
  const animated = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <Animated.View
      style={[{ height, width: width ?? '100%', borderRadius: radius.md, backgroundColor: color.overlay }, animated, style]}
    />
  );
}

function FullWrap({ children, full }: { children: React.ReactNode; full?: boolean }) {
  const insets = useSafeAreaInsets();
  if (!full) return <>{children}</>;
  return (
    <View style={{ flex: 1, backgroundColor: color.page, paddingTop: insets.top + space(6) }}>{children}</View>
  );
}

/** Loading state that says what it is doing. */
export function LoadingState({ message, full }: { message: string; full?: boolean }) {
  return (
    <FullWrap full={full}>
      <View style={{ gap: space(3), padding: space(5) }}>
        <Skeleton height={220} style={{ borderRadius: radius.xl }} />
        <Text style={[type.small, { textAlign: 'center' }]}>{message}</Text>
        <Skeleton height={92} style={{ borderRadius: radius.xl }} />
        <View style={{ flexDirection: 'row', gap: space(3) }}>
          <Skeleton height={84} width={'48%'} style={{ borderRadius: radius.lg }} />
          <Skeleton height={84} width={'48%'} style={{ borderRadius: radius.lg }} />
        </View>
      </View>
    </FullWrap>
  );
}

/** Error / offline state with retry. Distinguishes network from server errors. */
export function ErrorState({ error, onRetry, full }: { error: unknown; onRetry?: () => void; full?: boolean }) {
  const isNetwork = error instanceof ApiError && error.status === 0;
  const isForbidden = error instanceof ApiError && error.status === 403;
  const title = isNetwork ? 'Backend unreachable' : isForbidden ? 'Not permitted' : 'Something went wrong';
  const message =
    error instanceof ApiError
      ? error.message
      : error instanceof Error
        ? error.message
        : 'An unexpected error occurred.';
  return (
    <FullWrap full={full}>
      <Card style={{ margin: space(5), gap: space(3) }}>
        <Text style={type.h1}>{title}</Text>
        <Text style={type.bodySecondary}>{message}</Text>
        {isNetwork ? (
          <Text style={type.small}>
            Displayed data may be out of date. SymbioOS never fills gaps with invented values — reconnect to resume
            live forecasting.
          </Text>
        ) : null}
        {onRetry ? <Button title="Retry" kind="secondary" onPress={onRetry} /> : null}
      </Card>
    </FullWrap>
  );
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <Card tone="tinted" style={{ gap: space(2), alignItems: 'flex-start' }}>
      <Text style={type.h2}>{title}</Text>
      <Text style={type.small}>{body}</Text>
    </Card>
  );
}

/** Amber strip listing forecast data-quality notes (stale tank, excluded batches…). */
export function QualityNotes({ notes }: { notes: string[] }) {
  if (notes.length === 0) return null;
  return (
    <View
      style={{
        backgroundColor: color.warningDim,
        borderRadius: radius.lg,
        padding: space(4),
        gap: space(1),
      }}
    >
      <Text style={[type.label, { color: color.warning }]}>Data quality</Text>
      {notes.map((n, i) => (
        <Text key={i} style={[type.small, { color: color.ink }]}>
          {n}
        </Text>
      ))}
    </View>
  );
}

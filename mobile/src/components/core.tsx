import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { color, font, radius, shadow, space, type } from '../theme';

/**
 * Content card. `tone`:
 *  - 'surface' white primary card (radius.xl, soft shadow)
 *  - 'tinted'  green-tinted secondary card (radius.lg, no shadow)
 *  - 'forest'  deep-green feature card (radius.xl, stronger shadow)
 */
export function Card({
  children,
  style,
  tone = 'surface',
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  tone?: 'surface' | 'tinted' | 'forest';
}) {
  const base: ViewStyle =
    tone === 'forest'
      ? { backgroundColor: color.forest, borderRadius: radius.xl, ...shadow.card }
      : tone === 'tinted'
        ? { backgroundColor: color.tinted, borderRadius: radius.lg }
        : { backgroundColor: color.surface, borderRadius: radius.xl, ...shadow.card };
  return <View style={[base, { padding: space(5) }, style]}>{children}</View>;
}

/** Uppercase section label. */
export function Label({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[type.label, style]}>{children}</Text>;
}

export function Hairline({ style }: { style?: StyleProp<ViewStyle> }) {
  return (
    <View
      style={[{ height: StyleSheet.hairlineWidth, backgroundColor: color.hairlineStrong, marginVertical: space(3) }, style]}
    />
  );
}

/** Status pill: colored dot + label — never color alone. */
export function StatusPill({
  tint,
  dim,
  label,
  compact,
  onDark,
}: {
  tint: string;
  dim?: string;
  label: string;
  compact?: boolean;
  onDark?: boolean;
}) {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space(1.5),
        backgroundColor: dim ?? (onDark ? 'rgba(255,255,255,0.14)' : color.tinted),
        borderRadius: radius.pill,
        paddingHorizontal: compact ? space(2.5) : space(3),
        paddingVertical: compact ? 3 : space(1.5),
        alignSelf: 'flex-start',
      }}
    >
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: tint }} />
      <Text
        style={{
          fontFamily: font.semibold,
          fontSize: compact ? 12 : 13,
          color: onDark ? color.onDark : color.ink,
        }}
      >
        {label}
      </Text>
    </View>
  );
}

/** Pressable with press feedback and a light haptic tick. */
export function Tap({
  onPress,
  children,
  haptic = 'light',
  disabled,
  style,
  accessibilityLabel,
}: {
  onPress?: () => void;
  children: React.ReactNode;
  haptic?: 'light' | 'medium' | 'none';
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      onPress={() => {
        if (haptic !== 'none') {
          Haptics.impactAsync(
            haptic === 'medium' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light,
          ).catch(() => {});
        }
        onPress?.();
      }}
      style={({ pressed }) => [{ opacity: pressed ? 0.75 : 1 }, style as ViewStyle]}
      hitSlop={6}
    >
      {children}
    </Pressable>
  );
}

/** Primary / secondary / destructive action button with pending state. */
export function Button({
  title,
  onPress,
  kind = 'primary',
  pending = false,
  disabled = false,
  subtitle,
}: {
  title: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'destructive';
  pending?: boolean;
  disabled?: boolean;
  subtitle?: string;
}) {
  const bg = kind === 'primary' ? color.forest : kind === 'destructive' ? color.criticalDim : color.mint;
  const fg = kind === 'primary' ? color.onDark : kind === 'destructive' ? color.critical : color.forest;
  const inactive = disabled || pending;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy: pending }}
      disabled={inactive}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
        onPress();
      }}
      style={({ pressed }) => ({
        backgroundColor: bg,
        opacity: inactive ? 0.5 : pressed ? 0.88 : 1,
        borderRadius: radius.pill,
        minHeight: 54,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: space(6),
        paddingVertical: space(3),
      })}
    >
      {pending ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
          <ActivityIndicator size="small" color={fg} />
          {subtitle ? <Text style={{ fontFamily: font.semibold, fontSize: 15, color: fg }}>{subtitle}</Text> : null}
        </View>
      ) : (
        <Text style={{ fontFamily: font.semibold, fontSize: 16, color: fg }}>{title}</Text>
      )}
    </Pressable>
  );
}

/** Key/value row used across detail screens. */
export function KV({
  k,
  v,
  vStyle,
  children,
}: {
  k: string;
  v?: string;
  vStyle?: StyleProp<TextStyle>;
  children?: React.ReactNode;
}) {
  return (
    <View
      style={{
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: space(1.5),
        gap: space(3),
      }}
    >
      <Text style={[type.small, { flexShrink: 0 }]}>{k}</Text>
      {children ?? <Text style={[type.num, { textAlign: 'right', flexShrink: 1 }, vStyle]}>{v ?? '—'}</Text>}
    </View>
  );
}

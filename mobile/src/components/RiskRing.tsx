import React from 'react';
import { Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { color, font } from '../theme';

/**
 * Circular capacity indicator: a rounded arc showing tank headroom (or any
 * 0–100 fraction), with a large center value. Designed to sit over a hero,
 * inside a translucent glass disc, or on a white card (set `onDark`).
 */
export function RiskRing({
  size,
  fraction, // 0..1 of the ring to fill
  tint,
  value,
  unit,
  caption,
  onDark = false,
}: {
  size: number;
  fraction: number;
  tint: string;
  value: string;
  unit?: string;
  caption?: string;
  onDark?: boolean;
}) {
  const stroke = Math.max(7, size * 0.062);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0.02, Math.min(1, fraction));
  const track = onDark ? 'rgba(255,255,255,0.22)' : 'rgba(16,24,20,0.08)';
  const inkMain = onDark ? color.onDark : color.ink;
  const inkSub = onDark ? color.onDarkDim : color.inkSecondary;

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={tint}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${c * clamped} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      <View style={{ position: 'absolute', alignItems: 'center' }}>
        <Text
          style={{
            fontFamily: font.hero,
            fontSize: size * 0.21,
            lineHeight: size * 0.25,
            color: inkMain,
          }}
        >
          {value}
          {unit ? (
            <Text style={{ fontFamily: font.semibold, fontSize: size * 0.105, color: inkSub }}> {unit}</Text>
          ) : null}
        </Text>
        {caption ? (
          <Text
            style={{
              fontFamily: font.semibold,
              fontSize: Math.max(10, size * 0.075),
              color: inkSub,
              marginTop: 2,
            }}
          >
            {caption}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

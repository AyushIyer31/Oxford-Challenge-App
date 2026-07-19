import React from 'react';
import { ImageBackground, StatusBar, View, type ImageSourcePropType, type StyleProp, type ViewStyle } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { radius } from '../theme';

/** Light status-bar content while a hero screen is focused. */
export function HeroStatusBar() {
  const focused = useIsFocused();
  if (!focused) return null;
  return <StatusBar barStyle="light-content" animated />;
}

/**
 * Photographic hero with a deep-green duotone overlay for text readability.
 * The following screen content should use negative margin (see `SHEET_PULL`)
 * so the white sheet overlaps the hero's lower edge, as in premium iOS apps.
 */
export const SHEET_PULL = 36;

export function Hero({
  source,
  height,
  children,
  style,
  strength = 'standard',
}: {
  source: ImageSourcePropType;
  height: number;
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  strength?: 'standard' | 'dark';
}) {
  const topAlpha = strength === 'dark' ? 0.72 : 0.55;
  const midAlpha = strength === 'dark' ? 0.6 : 0.42;
  return (
    <ImageBackground source={source} resizeMode="cover" style={[{ height, width: '100%' }, style]}>
      <Svg width="100%" height="100%" style={{ position: 'absolute' }}>
        <Defs>
          <LinearGradient id="heroShade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#0C2A1F" stopOpacity={topAlpha} />
            <Stop offset="0.55" stopColor="#123D2E" stopOpacity={midAlpha} />
            <Stop offset="1" stopColor="#123D2E" stopOpacity={strength === 'dark' ? 0.8 : 0.68} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#heroShade)" />
      </Svg>
      {children}
    </ImageBackground>
  );
}

/** The rounded white sheet that overlaps a hero. Place directly after <Hero>. */
export function Sheet({
  children,
  style,
  background,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  background?: string;
}) {
  return (
    <View
      style={[
        {
          marginTop: -SHEET_PULL,
          borderTopLeftRadius: radius.sheet,
          borderTopRightRadius: radius.sheet,
          backgroundColor: background ?? '#F4F6F1',
          shadowColor: '#0C2A1F',
          shadowOpacity: 0.14,
          shadowRadius: 22,
          shadowOffset: { width: 0, height: -10 },
          elevation: 8,
          minHeight: SHEET_PULL * 2,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

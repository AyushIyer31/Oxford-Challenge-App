import React from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';

/**
 * Minimal structural type for the pieces of the React Navigation tab-bar
 * props we use ("@react-navigation/bottom-tabs" is a transitive dependency of
 * expo-router and its types are not directly resolvable here).
 */
interface TabBarProps {
  state: { index: number; routes: { key: string; name: string }[] };
  navigation: {
    emit: (e: { type: 'tabPress'; target: string; canPreventDefault: true }) => { defaultPrevented: boolean };
    navigate: (name: string) => void;
  };
}
import * as Haptics from 'expo-haptics';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { color, font, motion, radius, shadow, space } from '../theme';

const TAB_ICON: Record<string, keyof typeof MaterialCommunityIcons.glyphMap> = {
  index: 'pulse',
  schedule: 'chart-timeline',
  forecast: 'chart-bell-curve-cumulative',
  actions: 'check-decagram-outline',
  more: 'dots-horizontal-circle-outline',
};

const TAB_TITLE: Record<string, string> = {
  index: 'Pulse',
  schedule: 'Schedule',
  forecast: 'Forecast',
  actions: 'Actions',
  more: 'More',
};

/** Clearance content should leave at the bottom so the pill never covers it. */
export const TAB_BAR_CLEARANCE = 108;

function TabItem({
  routeName,
  focused,
  onPress,
  showLabel,
}: {
  routeName: string;
  focused: boolean;
  onPress: () => void;
  showLabel: boolean;
}) {
  const active = useSharedValue(focused ? 1 : 0);
  React.useEffect(() => {
    active.value = withTiming(focused ? 1 : 0, { duration: motion.base });
  }, [focused, active]);
  const bubble = useAnimatedStyle(() => ({
    opacity: active.value,
    transform: [{ scale: 0.7 + 0.3 * active.value }],
  }));

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: focused }}
      accessibilityLabel={TAB_TITLE[routeName] ?? routeName}
      onPress={() => {
        Haptics.selectionAsync().catch(() => {});
        onPress();
      }}
      style={{ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 52 }}
      hitSlop={8}
    >
      <View style={{ alignItems: 'center', justifyContent: 'center' }}>
        <Animated.View
          style={[
            {
              position: 'absolute',
              width: 44,
              height: 44,
              borderRadius: 22,
              backgroundColor: 'rgba(255,255,255,0.16)',
            },
            bubble,
          ]}
        />
        <MaterialCommunityIcons
          name={TAB_ICON[routeName] ?? 'circle-outline'}
          size={23}
          color={focused ? '#FFFFFF' : 'rgba(246,249,245,0.6)'}
        />
      </View>
      {showLabel ? (
        <Text
          style={{
            fontFamily: font.semibold,
            fontSize: 10,
            marginTop: 3,
            color: focused ? '#FFFFFF' : 'rgba(246,249,245,0.55)',
          }}
        >
          {TAB_TITLE[routeName] ?? routeName}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** Floating deep-forest pill navigation, safe-area aware. */
export function FloatingTabBar({ state, navigation }: TabBarProps) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const showLabel = width >= 375;

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: Math.max(insets.bottom, 12),
        alignItems: 'center',
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          backgroundColor: color.forestDeep,
          borderRadius: radius.pill,
          paddingHorizontal: space(2),
          paddingVertical: space(2),
          width: Math.min(width - space(10), 400),
          ...shadow.float,
        }}
      >
        {state.routes.map((route, index) => (
          <TabItem
            key={route.key}
            routeName={route.name}
            focused={state.index === index}
            showLabel={showLabel}
            onPress={() => {
              const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (state.index !== index && !event.defaultPrevented) {
                navigation.navigate(route.name);
              }
            }}
          />
        ))}
      </View>
    </View>
  );
}

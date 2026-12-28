import {
  BottomTabBarProps,
  BottomTabScreenProps,
} from "@react-navigation/bottom-tabs";
import { CompositeScreenProps, useIsFocused } from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { BlurView } from "expo-blur";
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import React, { createContext, useContext, useEffect, useRef } from "react";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useTheme } from "../context/ThemeContext";
import { useMotionEnabled } from "../hooks/useReducedMotion";
import { RootStackParamList, TabParamList } from "./types";

// The tab bar is a lightweight floating Liquid Glass tab bar
// (FloatingGlassTabBar below), which replaced the former Reanimated-based one. It keeps a sliding
// selection indicator (the highlight behind the active tab) and vertically
// centered icons/labels, without the gesture/worklets machinery that broke
// under Reanimated 4.

// --- Tab transition context ---

export type TabTransitionValue = { direction: -1 | 0 | 1; tick: number };

export const TabTransitionContext = createContext<TabTransitionValue>({
  direction: 0,
  tick: 0,
});

export const useTabTransition = () => useContext(TabTransitionContext);

// --- Animated wrapper for tab screens ---

const TabScreenTransition = ({ children }: { children: React.ReactNode }) => {
  const { direction, tick } = useTabTransition();
  const isFocused = useIsFocused();
  // Honour the OS "Reduce motion" setting and the in-app toggle (RGAA 13.8).
  const motionEnabled = useMotionEnabled();
  const translateX = useRef(new Animated.Value(0)).current;
  const opacity = useRef(new Animated.Value(1)).current;
  // Tick of the last slide we actually animated. Regaining focus (e.g. swiping
  // back from a stack screen) flips isFocused without changing tick — we must
  // NOT re-run the slide then, or the revealed tab visibly rebounds.
  const lastAnimatedTick = useRef(0);

  useEffect(() => {
    if (!isFocused) {
      return;
    }

    // Only a real tab switch bumps `tick`. If it hasn't changed since we last
    // animated (focus regained, re-render), just sit still at rest.
    if (tick === 0 || tick === lastAnimatedTick.current) {
      translateX.setValue(0);
      opacity.setValue(1);
      return;
    }
    lastAnimatedTick.current = tick;

    if (!motionEnabled) {
      translateX.setValue(0);
      opacity.setValue(1);
      return;
    }

    const offset = direction === 0 ? 0 : direction > 0 ? 8 : -8;
    translateX.setValue(offset);
    opacity.setValue(1);

    Animated.timing(translateX, {
      toValue: 0,
      duration: 160,
      useNativeDriver: true,
    }).start();
  }, [direction, isFocused, motionEnabled, opacity, tick, translateX]);

  return (
    <Animated.View
      style={[styles.tabContent, { transform: [{ translateX }], opacity }]}
    >
      {children}
    </Animated.View>
  );
};

// --- Floating Liquid Glass tab bar ---

const ITEM_WIDTH = 96;
const PILL_HEIGHT = 58;
const ANDROID_PILL_GAP = 12;
/**
 * Horizontal gap between the selection capsule and its tab slot. Smaller than
 * the vertical inset (6) so the capsule is as wide as the slot allows: with 5
 * tabs on a phone, a long label used to spill past a narrower capsule.
 */
const INDICATOR_INSET_X = 3;
/** Breathing room kept between the label and the capsule's edges. */
const LABEL_PADDING_X = 2;
/**
 * Tab label size. 11pt is the floor for a readable tab label (the native iOS
 * tab bar uses 10–11pt); the labels set in MainTabs fit a 360pt wide phone
 * with 5 tabs at this size, because slots follow label length (getTabLayout).
 */
export const TAB_LABEL_FONT_SIZE = 11;
/**
 * Labels follow the system text size up to this factor (11pt → 13.2pt). Past
 * it, the fixed-height pill would clip them; the label box ellipsizes as a
 * last resort.
 */
export const TAB_LABEL_MAX_FONT_SCALE = 1.2;

/** Capsule + label widths for one tab slot (exported for tests). */
export function getTabItemMetrics(itemWidth: number): {
  indicatorWidth: number;
  labelWidth: number;
} {
  const indicatorWidth = Math.max(0, itemWidth - INDICATOR_INSET_X * 2);
  return {
    indicatorWidth,
    labelWidth: Math.max(0, indicatorWidth - LABEL_PADDING_X * 2),
  };
}

/**
 * Estimated width of one label character at TAB_LABEL_FONT_SIZE. Slightly
 * generous: "Événements", the widest label, measures about 6.4pt per character.
 */
const LABEL_CHAR_WIDTH = 6.6;
/** Keeps the slot of a short label ("Club") at the 44pt touch target. */
const MIN_LABEL_WIDTH = 34;

/**
 * Splits the pill between the tabs according to label length. Equal slots
 * truncated "Événements" on most phones with 5 tabs, while the shorter labels
 * next to it had room to spare. Any width left over is shared equally.
 */
export function getTabLayout(
  labels: string[],
  pillWidth: number,
): {
  slots: { x: number; width: number }[];
  maxFontScale: number;
} {
  const inset = (INDICATOR_INSET_X + LABEL_PADDING_X) * 2;
  const available = Math.max(0, pillWidth - inset * labels.length);
  const needs = labels.map((label) =>
    Math.max(MIN_LABEL_WIDTH, label.length * LABEL_CHAR_WIDTH),
  );
  const total = needs.reduce((sum, need) => sum + need, 0);
  const scale = Math.min(TAB_LABEL_MAX_FONT_SCALE, available / total);
  const spare = (available - total * scale) / labels.length;

  let x = 0;
  const slots = needs.map((need) => {
    const slot = { x, width: need * scale + spare + inset };
    x += slot.width;
    return slot;
  });
  // Larger system text only grows as far as the labels still fit.
  return { slots, maxFontScale: Math.max(1, scale) };
}

const FloatingGlassTabBar = ({
  state,
  descriptors,
  navigation,
}: BottomTabBarProps) => {
  const { theme, isDark } = useTheme();
  const motionEnabled = useMotionEnabled();
  const motionEnabledRef = useRef(motionEnabled);
  motionEnabledRef.current = motionEnabled;
  const { width: screenWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Android draws edge-to-edge: a fixed offset left the pill on top of the
  // 3-button navigation bar. Anchor it above the system inset there; iOS keeps
  // its validated 24px offset (the home indicator sits under the pill).
  const bottomOffset =
    Platform.OS === "android" ? insets.bottom + ANDROID_PILL_GAP : 24;

  const count = state.routes.length;
  const pillWidth = Math.min(count * ITEM_WIDTH + 16, screenWidth - 32);
  const labels = state.routes.map((route) => {
    const { options } = descriptors[route.key];
    const label = options.tabBarLabel ?? options.title ?? route.name;
    return typeof label === "string" ? label : "";
  });
  const { slots, maxFontScale } = getTabLayout(labels, pillWidth);
  const { indicatorWidth } = getTabItemMetrics(slots[state.index].width);
  const indicatorTarget = slots[state.index].x + INDICATOR_INSET_X;

  const translateX = useRef(new Animated.Value(indicatorTarget)).current;
  const isDraggingRef = useRef(false);

  useEffect(() => {
    // Skip while a drag is in progress so the finger stays in control.
    if (isDraggingRef.current) return;
    if (!motionEnabled) {
      translateX.setValue(indicatorTarget);
      return;
    }
    Animated.spring(translateX, {
      toValue: indicatorTarget,
      useNativeDriver: true,
      speed: 18,
      bounciness: 6,
    }).start();
  }, [indicatorTarget, motionEnabled, translateX]);

  // Drag-to-switch: hold the pill and slide, snap to the nearest tab on release.
  // Uses a JS-thread pan (runOnJS) driving the RN Animated.Value — no reanimated
  // worklets, so it survives the SDK 55/57 (reanimated 3/4) split that broke the
  // old worklet-driven tab bar gesture.
  const layoutRef = useRef({ slots, index: state.index });
  layoutRef.current = { slots, index: state.index };
  const navRef = useRef({ navigation, routes: state.routes });
  navRef.current = { navigation, routes: state.routes };
  const dragBaseRef = useRef(0);
  const lastXRef = useRef(indicatorTarget);

  const targetForIndex = (i: number) =>
    layoutRef.current.slots[i].x + INDICATOR_INSET_X;

  const settleTo = (i: number) => {
    const { navigation: nav, routes } = navRef.current;
    const route = routes[i] as (typeof routes)[number] | undefined;
    if (route) {
      const focused = layoutRef.current.index === i;
      const event = nav.emit({
        type: "tabPress",
        target: route.key,
        canPreventDefault: true,
      });
      if (!focused && !event.defaultPrevented) {
        nav.navigate(route.name);
      }
    }
    if (!motionEnabledRef.current) {
      translateX.setValue(targetForIndex(i));
      return;
    }
    Animated.spring(translateX, {
      toValue: targetForIndex(i),
      useNativeDriver: true,
      speed: 18,
      bounciness: 6,
    }).start();
  };

  const panGesture = useRef(
    Gesture.Pan()
      .runOnJS(true)
      .activeOffsetX([-10, 10])
      .onBegin(() => {
        // Capture the start position, but do NOT flag dragging yet: onBegin
        // fires on every touch-down, including a plain tap. Flagging here made
        // the route-change spring (guarded by isDragging) skip on tap, so the
        // indicator stayed on the previous tab. Only a real move (onUpdate)
        // counts as dragging.
        dragBaseRef.current = targetForIndex(layoutRef.current.index);
      })
      .onUpdate((e) => {
        isDraggingRef.current = true;
        const min = targetForIndex(0);
        const max = targetForIndex(layoutRef.current.slots.length - 1);
        const x = Math.max(
          min,
          Math.min(dragBaseRef.current + e.translationX, max),
        );
        lastXRef.current = x;
        translateX.setValue(x);
      })
      .onEnd(() => {
        isDraggingRef.current = false;
        // Snap to the tab whose resting position is closest to the capsule.
        const distances = layoutRef.current.slots.map((_, i) =>
          Math.abs(targetForIndex(i) - lastXRef.current),
        );
        settleTo(distances.indexOf(Math.min(...distances)));
      })
      .onFinalize(() => {
        isDraggingRef.current = false;
      }),
  ).current;

  return (
    <View
      testID="floating-tab-bar"
      style={[styles.tabBarContainer, { bottom: bottomOffset }]}
      pointerEvents="box-none"
    >
      <GestureDetector gesture={panGesture}>
        {/* tablist: VoiceOver/TalkBack announce "onglet, 2 sur 5". Not
            `accessible` itself, so each tab stays its own focusable element
            (and keeps its testID reachable for Maestro). */}
        <View
          accessibilityRole="tablist"
          style={[styles.pill, { width: pillWidth }]}
        >
          {isLiquidGlassAvailable() ? (
            <GlassView
              glassEffectStyle="regular"
              style={styles.pillBackground}
            />
          ) : Platform.OS === "android" ? (
            // expo-blur has no real blur on Android: "systemChromeMaterial" is
            // an iOS material and falls back to a light translucent veil that
            // ignores the theme and lets content bleed through. Use an opaque
            // themed surface instead.
            <View
              testID="tab-bar-surface"
              style={[
                styles.pillBackground,
                { backgroundColor: theme.surface },
              ]}
            />
          ) : (
            <BlurView
              testID="tab-bar-blur"
              tint="systemChromeMaterial"
              intensity={80}
              style={styles.pillBackground}
            />
          )}

          <Animated.View
            pointerEvents="none"
            style={[
              styles.indicator,
              { width: indicatorWidth, transform: [{ translateX }] },
            ]}
          >
            {isLiquidGlassAvailable() ? (
              // On iOS 26 the selection highlight is a real Liquid Glass capsule,
              // tinted with the brand color, that lifts above the bar's glass.
              <GlassView
                glassEffectStyle="regular"
                tintColor={`${theme.primary}40`}
                isInteractive
                style={styles.indicatorFill}
              />
            ) : (
              <View
                style={[
                  styles.indicatorFill,
                  {
                    backgroundColor: isDark
                      ? "rgba(255,255,255,0.15)"
                      : `${theme.primary}20`,
                  },
                ]}
              />
            )}
          </Animated.View>

          {state.routes.map((route, index) => {
            const { options } = descriptors[route.key];
            const focused = state.index === index;
            const color = focused ? theme.primaryText : theme.textSecondary;

            const labelValue =
              options.tabBarLabel ?? options.title ?? route.name;
            // Icon-only tabs must still be named for screen readers: fall back
            // to the visible label (the icon itself is decorative).
            const a11yLabel =
              options.tabBarAccessibilityLabel ??
              (typeof labelValue === "string" ? labelValue : route.name);

            const onPress = () => {
              const event = navigation.emit({
                type: "tabPress",
                target: route.key,
                canPreventDefault: true,
              });
              if (!focused && !event.defaultPrevented) {
                navigation.navigate(route.name);
              }
            };

            const onLongPress = () => {
              navigation.emit({ type: "tabLongPress", target: route.key });
            };

            return (
              <Pressable
                key={route.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: focused }}
                accessibilityLabel={a11yLabel}
                accessibilityHint={
                  focused ? "Onglet affiché" : `Affiche l'onglet ${a11yLabel}`
                }
                testID={
                  (options as unknown as { tabBarTestID?: string }).tabBarTestID
                }
                onPress={onPress}
                onLongPress={onLongPress}
                style={[styles.tabButton, { width: slots[index].width }]}
              >
                {options.tabBarIcon?.({ focused, color, size: 24 })}
                {typeof labelValue === "string" && labelValue.length > 0 ? (
                  // Fixed-width, clipping box: a Text maxWidth alone did not
                  // stop a long label from spilling past the capsule on
                  // device (beta feedback), notably with a larger system text
                  // size. The box hard-bounds the label inside the capsule.
                  <View
                    testID={`tab-label-box-${route.key}`}
                    style={[
                      styles.tabLabelBox,
                      {
                        width: getTabItemMetrics(slots[index].width).labelWidth,
                      },
                    ]}
                  >
                    <Text
                      numberOfLines={1}
                      ellipsizeMode="tail"
                      // Labels follow the system text size, capped so they
                      // stay inside the fixed-height pill and the capsule.
                      maxFontSizeMultiplier={maxFontScale}
                      // Best effort only: adjustsFontSizeToFit does not shrink
                      // text under this RN / New Arch build; the box above is
                      // the real guarantee.
                      adjustsFontSizeToFit
                      minimumFontScale={0.8}
                      style={[styles.tabLabel, { color }]}
                    >
                      {labelValue}
                    </Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </GestureDetector>
    </View>
  );
};

const styles = StyleSheet.create({
  tabContent: {
    flex: 1,
  },
  tabBarContainer: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
  },
  pill: {
    height: PILL_HEIGHT,
    flexDirection: "row",
    alignItems: "stretch",
    borderRadius: 29,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(120,120,128,0.24)",
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 8,
  },
  pillBackground: {
    ...StyleSheet.absoluteFill,
    borderRadius: 29,
  },
  indicator: {
    position: "absolute",
    top: 6,
    bottom: 6,
    left: 0,
    // Concentrique : rayon extérieur (29) − inset (6) = 23.
    borderRadius: 23,
    overflow: "hidden",
  },
  indicatorFill: {
    flex: 1,
    borderRadius: 23,
  },
  tabButton: {
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    paddingHorizontal: INDICATOR_INSET_X,
  },
  tabLabelBox: {
    // No alignItems: the Text stretches to the box width, so it ellipsizes
    // (textAlign centers it) instead of overflowing its own measured width.
    overflow: "hidden",
  },
  tabLabel: {
    textAlign: "center",
    // Readable size; a longer label gets a wider slot (getTabLayout) instead
    // of smaller type (adjustsFontSizeToFit is broken on New Arch).
    fontFamily: "DMSans-Medium",
    fontSize: TAB_LABEL_FONT_SIZE,
    fontWeight: "500",
  },
});

// --- HOC to wrap screens with tab transition ---

export type TabScreenComponent = React.ComponentType<
  CompositeScreenProps<
    BottomTabScreenProps<TabParamList, keyof TabParamList>,
    NativeStackScreenProps<RootStackParamList>
  >
>;

export const withTabTransition = <P extends object>(
  Component: React.ComponentType<P>,
): React.ComponentType<P> => {
  const Wrapped = (props: P) => (
    <TabScreenTransition>
      <Component {...props} />
    </TabScreenTransition>
  );
  Wrapped.displayName = `WithTabTransition(${
    Component.displayName ?? Component.name
  })`;
  return Wrapped as React.ComponentType<P>;
};

// --- Tab bar that reports index changes ---

interface TabBarWithTransitionProps extends BottomTabBarProps {
  onIndexChange: (index: number) => void;
}

export const TabBarWithTransition = ({
  onIndexChange,
  ...props
}: TabBarWithTransitionProps) => {
  useEffect(() => {
    onIndexChange(props.state.index);
  }, [onIndexChange, props.state.index]);

  return <FloatingGlassTabBar {...props} />;
};

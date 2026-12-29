import { LinearGradient } from "expo-linear-gradient";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import {
  Animated,
  LayoutChangeEvent,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { useTheme } from "../context/ThemeContext";
import { useMotionEnabled } from "../hooks/useReducedMotion";
import { theme as appTheme } from "../theme";
import { AppText } from "./AppText";

interface FluidSegmentedTabProps {
  options: {
    label: string;
    value: string;
    /** Spoken instead of `label`, for an abbreviation. Must contain it. */
    accessibilityLabel?: string;
  }[];
  activeValue: string;
  onChange: (value: string) => void;
  testID?: string;
}

/** Largest text scale of a segment label (#22): the capsule grows with it. */
export const SEGMENT_TEXT_MAX_SCALE = 2;

const LABEL_FONT_SIZE = appTheme.typography.body.fontSize;
const LABEL_LINE_HEIGHT = appTheme.typography.body.lineHeight;
const CAPSULE_PADDING = 4;
const MIN_SEGMENT_HEIGHT = 40;
/** Smallest size a label is drawn at; past it, the label is cut with « … ». */
const MIN_LABEL_FONT_SIZE = 11;
/** Rounded-up average advance of a DM Sans glyph, in em. */
const GLYPH_WIDTH_EM = 0.6;

/**
 * Font size at which the longest label fits its segment, the same for every
 * segment. Computed rather than left to `adjustsFontSizeToFit`: on Android
 * that one can shrink a label that fits down to an unreadable 4pt (#1416).
 */
export function getSegmentFontSize(
  labels: string[],
  tabWidth: number,
  fontScale: number,
): number {
  const longest = Math.max(1, ...labels.map((label) => label.length));
  if (tabWidth <= 0) return LABEL_FONT_SIZE;
  // The system scale is applied on top of the size returned here.
  const scale = Math.min(fontScale, SEGMENT_TEXT_MAX_SCALE);
  const fitting = Math.max(
    tabWidth / (longest * GLYPH_WIDTH_EM),
    MIN_LABEL_FONT_SIZE,
  );
  return Math.min(LABEL_FONT_SIZE, fitting / scale);
}

/** Height of the capsule: 48pt, more when the scaled label needs it. */
export function getCapsuleHeight(fontScale: number): number {
  const line = LABEL_LINE_HEIGHT * Math.min(fontScale, SEGMENT_TEXT_MAX_SCALE);
  return Math.max(MIN_SEGMENT_HEIGHT, Math.ceil(line)) + 2 * CAPSULE_PADDING;
}

const GradientBackground = ({ borderRadius }: { borderRadius: number }) => (
  <LinearGradient
    colors={appTheme.gradients.primary}
    start={{ x: 0, y: 0 }}
    end={{ x: 1, y: 1 }}
    style={[StyleSheet.absoluteFill, { borderRadius }]}
  />
);

export const FluidSegmentedTab: React.FC<FluidSegmentedTabProps> = ({
  options,
  activeValue,
  onChange,
  testID,
}) => {
  const { theme } = useTheme();
  // In-app toggle AND the OS "Reduce motion" setting (RGAA 13.8).
  const animationsEnabled = useMotionEnabled();
  const animationsEnabledRef = useRef(animationsEnabled);
  animationsEnabledRef.current = animationsEnabled;
  const [containerWidth, setContainerWidth] = useState(0);
  const { fontScale } = useWindowDimensions();

  const tabWidth = useMemo(
    () => containerWidth / options.length,
    [containerWidth, options.length],
  );
  const labelSize = useMemo(
    () => ({
      fontSize: getSegmentFontSize(
        options.map((o) => o.label),
        tabWidth,
        fontScale,
      ),
    }),
    [options, tabWidth, fontScale],
  );
  const activeIndex = useMemo(
    () => options.findIndex((o) => o.value === activeValue),
    [options, activeValue],
  );

  const translateX = useRef(new Animated.Value(0)).current;
  const isDraggingRef = useRef(false);

  useEffect(() => {
    // Skip while a drag is in progress so the finger stays in control.
    if (isDraggingRef.current) return;
    if (activeIndex === -1 || tabWidth <= 0) return;
    const target = activeIndex * tabWidth;
    if (animationsEnabled) {
      Animated.spring(translateX, {
        toValue: target,
        damping: 15,
        stiffness: 100,
        mass: 0.5,
        useNativeDriver: true,
      }).start();
    } else {
      translateX.setValue(target);
    }
  }, [activeIndex, tabWidth, animationsEnabled, translateX]);

  // Drag-to-switch: hold the indicator and slide, snap to the nearest segment on
  // release. Same SDK-agnostic pattern as the floating tab bar — a JS-thread pan
  // (runOnJS) driving the RN Animated.Value, no reanimated worklets. activeOffsetX
  // means the pan only engages after a real horizontal move, so a plain tap still
  // reaches the Pressables below. isDragging is flagged in onUpdate (not onBegin,
  // which fires on every touch-down) so a tap doesn't block the selection spring.
  const layoutRef = useRef({ tabWidth, count: options.length, activeIndex });
  layoutRef.current = { tabWidth, count: options.length, activeIndex };
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const changeRef = useRef(onChange);
  changeRef.current = onChange;
  const dragBaseRef = useRef(0);
  const lastXRef = useRef(0);

  const panGesture = useRef(
    Gesture.Pan()
      .runOnJS(true)
      .activeOffsetX([-10, 10])
      .onBegin(() => {
        const { activeIndex: i, tabWidth: tw } = layoutRef.current;
        dragBaseRef.current = Math.max(i, 0) * tw;
      })
      .onUpdate((e) => {
        isDraggingRef.current = true;
        const { tabWidth: tw, count } = layoutRef.current;
        if (tw <= 0) return;
        const max = (count - 1) * tw;
        const x = Math.max(
          0,
          Math.min(dragBaseRef.current + e.translationX, max),
        );
        lastXRef.current = x;
        translateX.setValue(x);
      })
      .onEnd(() => {
        isDraggingRef.current = false;
        const { tabWidth: tw, count } = layoutRef.current;
        if (tw <= 0) return;
        const idx = Math.max(
          0,
          Math.min(Math.round(lastXRef.current / tw), count - 1),
        );
        const opt = optionsRef.current[idx] as
          | { label: string; value: string }
          | undefined;
        if (opt) changeRef.current(opt.value);
        // Snap the indicator to the resolved segment (needed when the drag stays
        // within the same segment, where onChange fires no state update).
        if (!animationsEnabledRef.current) {
          translateX.setValue(idx * tw);
          return;
        }
        Animated.spring(translateX, {
          toValue: idx * tw,
          damping: 15,
          stiffness: 100,
          mass: 0.5,
          useNativeDriver: true,
        }).start();
      })
      .onFinalize(() => {
        isDraggingRef.current = false;
      }),
  ).current;

  return (
    <View
      testID={testID}
      style={[
        styles.container,
        { backgroundColor: theme.surface, height: getCapsuleHeight(fontScale) },
      ]}
      onLayout={(e: LayoutChangeEvent) => {
        const w = e.nativeEvent.layout.width - 8;
        setContainerWidth(w);
      }}
    >
      <GestureDetector gesture={panGesture}>
        {/* tablist + tab roles: screen readers announce "onglet, 1 sur 4"
            and which segment is selected. */}
        <View accessibilityRole="tablist" style={styles.gestureContainer}>
          {tabWidth > 0 && (
            <Animated.View
              collapsable={false}
              style={[
                styles.indicator,
                styles.indicatorColor,
                { width: tabWidth, transform: [{ translateX }] },
              ]}
            >
              <GradientBackground borderRadius={22} />
            </Animated.View>
          )}

          <View style={styles.contentContainer}>
            {options.map((opt) => {
              const isActive = activeValue === opt.value;
              const spokenLabel = opt.accessibilityLabel ?? opt.label;
              const textColor = isActive
                ? "#FFFFFF"
                : theme.dark
                  ? "#FFFFFF"
                  : theme.textSecondary;

              return (
                <Pressable
                  accessibilityRole="tab"
                  accessibilityLabel={spokenLabel}
                  accessibilityState={{ selected: isActive }}
                  accessibilityHint={
                    isActive ? "Filtre actif" : `Affiche : ${spokenLabel}`
                  }
                  key={opt.value}
                  // The segment is at least 40pt tall inside a 48pt capsule: extend the
                  // touch area to the capsule edges (>= 44pt).
                  hitSlop={{ top: 4, bottom: 4 }}
                  style={[styles.tabButton, { width: tabWidth }]}
                  onPress={() => onChange(opt.value)}
                  testID={testID ? `${testID}-${opt.value}` : undefined}
                >
                  <View style={[styles.labelWrapper, { width: tabWidth }]}>
                    <AppText
                      variant="body"
                      weight={isActive ? "600" : "normal"}
                      numberOfLines={1}
                      // Grows with the system text size, and the capsule with it
                      // (#22, large text).
                      maxFontSizeMultiplier={SEGMENT_TEXT_MAX_SCALE}
                      style={[
                        styles.labelText,
                        labelSize,
                        { color: textColor },
                      ]}
                    >
                      {opt.label}
                    </AppText>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      </GestureDetector>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    padding: CAPSULE_PADDING,
    // Same radius as the floating tab-bar pill (RN clamps to height/2 => capsule).
    borderRadius: 29,
  },
  indicator: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    borderRadius: 22,
    overflow: "hidden",
  },
  contentContainer: {
    flexDirection: "row",
    position: "relative",
    height: "100%",
    alignItems: "center",
  },
  tabButton: {
    height: "100%",
    justifyContent: "center",
    alignItems: "center",
  },
  gestureContainer: {
    flex: 1,
    height: "100%",
    width: "100%",
  },
  indicatorColor: {
    backgroundColor: appTheme.colors.ffdCyanDeep,
  },
  labelWrapper: {
    zIndex: 10,
    elevation: 10,
    justifyContent: "center",
    alignItems: "center",
  },
  labelText: {
    textAlign: "center",
  },
});

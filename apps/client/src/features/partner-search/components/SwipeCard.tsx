import React, { useCallback, useMemo, useRef } from "react";
import { StyleSheet, useWindowDimensions } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { AppText } from "../../../components/AppText";
import { useTheme } from "../../../context/ThemeContext";
import { useMotionEnabled } from "../../../hooks/useReducedMotion";

interface SwipeCardProps {
  onSwipe: (liked: boolean) => void;
  onPress: () => void;
  /** Receives the press handler: a drag ending on the card is not a press. */
  children: (press: () => void) => React.ReactNode;
}

/**
 * Card decided by a swipe: right to dance together, left to pass. The two
 * buttons under it do the same, for those who cannot or do not swipe.
 */
export function SwipeCard({ onSwipe, onPress, children }: SwipeCardProps) {
  const { theme } = useTheme();
  const { width } = useWindowDimensions();
  const motion = useMotionEnabled();
  const x = useSharedValue(0);

  const lastDrag = useRef(0);

  const decide = useCallback((liked: boolean) => onSwipe(liked), [onSwipe]);
  const dragged = useCallback(() => {
    lastDrag.current = Date.now();
  }, []);
  const press = () => {
    if (Date.now() - lastDrag.current > 300) onPress();
  };

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX([-15, 15])
        .failOffsetY([-15, 15])
        .onUpdate((event) => {
          x.value = event.translationX;
        })
        .onEnd((event) => {
          runOnJS(dragged)();
          if (Math.abs(event.translationX) < width * 0.3) {
            x.value = withTiming(0);
            return;
          }
          const liked = event.translationX > 0;
          if (!motion) {
            runOnJS(decide)(liked);
            return;
          }
          x.value = withTiming(
            (liked ? 1.5 : -1.5) * width,
            { duration: 180 },
            (finished) => {
              if (finished) runOnJS(decide)(liked);
            },
          );
        }),
    [decide, dragged, motion, width, x],
  );

  const cardStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.value },
      { rotate: `${motion ? (x.value / width) * 12 : 0}deg` },
    ],
  }));
  const likeStyle = useAnimatedStyle(() => ({
    opacity: interpolate(x.value, [20, 100], [0, 1], Extrapolation.CLAMP),
  }));
  const passStyle = useAnimatedStyle(() => ({
    opacity: interpolate(x.value, [-100, -20], [1, 0], Extrapolation.CLAMP),
  }));

  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[styles.card, cardStyle]}>
        {children(press)}
        <Animated.View
          style={[
            styles.stamp,
            styles.like,
            { backgroundColor: theme.primaryFill },
            likeStyle,
          ]}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <AppText variant="button" color="#FFFFFF">
            Danser ensemble
          </AppText>
        </Animated.View>
        <Animated.View
          style={[
            styles.stamp,
            styles.pass,
            { backgroundColor: theme.mutedFill },
            passStyle,
          ]}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <AppText variant="button" color="#FFFFFF">
            Passer
          </AppText>
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  card: { flex: 1 },
  stamp: {
    position: "absolute",
    top: 20,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
  },
  like: { left: 16 },
  pass: { right: 16 },
});

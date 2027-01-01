import React, { useCallback, useMemo } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  TextStyle,
  ViewStyle,
  type ViewInstance,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";

import { useTheme } from "../context/ThemeContext";
import { theme } from "../theme";
import { AppText } from "./AppText";

// Native Gradient Helper
import { LinearGradient } from "expo-linear-gradient";

type ButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "danger";

interface AppButtonProps {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  icon?: React.ReactNode;
  style?: ViewStyle;
  textStyle?: TextStyle;
  testID?: string;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /**
   * `compact`: 44pt minimum height (DESIGN.md touch target) and tighter
   * padding, for buttons stacked in a list row. Set on the button itself:
   * sizing only the outer `style` left the 56pt button overflowing its box,
   * so stacked buttons overlapped (#549).
   */
  size?: "default" | "compact";
}

const GradientBackground = React.memo<{ borderRadius: number }>(
  ({ borderRadius }) => (
    <LinearGradient
      colors={theme.gradients.primary}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[StyleSheet.absoluteFill, { borderRadius }]}
    />
  ),
);

/**
 * The ref reaches the inner Pressable, so a modal opened by the button can
 * return the screen reader focus to it on close (`useRestoreFocusOnClose`).
 */
const AppButtonComponent = React.forwardRef<ViewInstance, AppButtonProps>(
  function AppButtonComponent(
    {
      title,
      onPress,
      variant = "primary",
      loading = false,
      disabled = false,
      icon,
      style,
      textStyle,
      testID,
      accessibilityLabel,
      accessibilityHint,
      size = "default",
    },
    ref,
  ) {
    const compact = size === "compact";
    // The in-app theme (honours the user's light/dark/system choice), not the
    // OS scheme: a forced dark mode on a light phone used to keep light-mode
    // outline/ghost labels (ffdBlue, ~2:1 on the dark surfaces).
    const { theme: currentTheme } = useTheme();
    const palette = theme.colors;

    // Animation State
    const scale = useSharedValue(1);

    const animatedStyle = useAnimatedStyle(() => {
      return {
        transform: [{ scale: scale.value }],
      };
    });

    const handlePressIn = useCallback(() => {
      if (!disabled && !loading) {
        scale.value = withSpring(0.96, { damping: 10, stiffness: 300 });
      }
    }, [disabled, loading, scale]);

    const handlePressOut = useCallback(() => {
      if (!disabled && !loading) {
        scale.value = withSpring(1, { damping: 10, stiffness: 300 });
      }
    }, [disabled, loading, scale]);

    // Memoize color calculations based on variant and state
    const {
      backgroundColor,
      textColor,
      borderColor,
      borderWidth,
      showGradient,
    } = useMemo(() => {
      const isPrimary = variant === "primary";
      const showGrad = isPrimary && !disabled;
      let bgColor: string;
      let txtColor: string;
      let bdrColor: string = "transparent";
      let bdrWidth = 0;

      switch (variant) {
        case "primary":
          bgColor = disabled ? currentTheme.disabledFill : "transparent";
          txtColor = disabled ? currentTheme.onDisabled : palette.white;
          break;
        case "secondary":
          bgColor = disabled ? currentTheme.disabledFill : currentTheme.accent;
          txtColor = disabled ? currentTheme.onDisabled : palette.white;
          break;
        case "outline":
          bgColor = "transparent";
          txtColor = disabled
            ? currentTheme.textSecondary
            : currentTheme.primary;
          bdrColor = disabled
            ? currentTheme.textSecondary
            : currentTheme.primary;
          bdrWidth = 1;
          break;
        case "ghost":
          bgColor = "transparent";
          txtColor = disabled
            ? currentTheme.textSecondary
            : currentTheme.primary;
          break;
        case "danger":
          bgColor = disabled ? currentTheme.disabledFill : palette.error;
          txtColor = disabled ? currentTheme.onDisabled : palette.white;
          break;
        default:
          bgColor = currentTheme.primaryFill;
          txtColor = currentTheme.onPrimary;
      }

      return {
        backgroundColor: bgColor,
        textColor: txtColor,
        borderColor: bdrColor,
        borderWidth: bdrWidth,
        showGradient: showGrad,
      };
    }, [variant, disabled, currentTheme, palette]);

    const buttonStyle = useMemo(
      () => [
        styles.button,
        compact && styles.compactButton,
        { backgroundColor, borderColor, borderWidth },
        variant === "primary" && !disabled && styles.primaryShadow,
      ],
      [variant, backgroundColor, borderColor, borderWidth, disabled, compact],
    );

    const textStyleWithColor = useMemo(
      () => [
        styles.text,
        { color: textColor },
        icon ? styles.textWithIcon : undefined,
        textStyle,
      ],
      [textColor, icon, textStyle],
    );

    return (
      <Animated.View style={[style, animatedStyle]}>
        <Pressable
          ref={ref}
          style={buttonStyle}
          onPress={onPress}
          onPressIn={handlePressIn}
          onPressOut={handlePressOut}
          disabled={disabled || loading}
          testID={testID ?? `button-${variant}`}
          accessibilityRole="button"
          accessibilityState={{ disabled: disabled || loading, busy: loading }}
          accessibilityLabel={accessibilityLabel ?? title}
          accessibilityHint={accessibilityHint}
        >
          {showGradient && (
            <GradientBackground
              borderRadius={compact ? COMPACT_RADIUS : DEFAULT_RADIUS}
            />
          )}

          {loading ? (
            <ActivityIndicator color={textColor} testID="button-loader" />
          ) : (
            <>
              {icon}
              <AppText
                variant="button"
                // 200 %, the WCAG size: larger, two stacked buttons leave no
                // height to the text they answer (#1541).
                maxFontSizeMultiplier={2}
                style={textStyleWithColor}
              >
                {title}
              </AppText>
            </>
          )}
        </Pressable>
      </Animated.View>
    );
  },
);

export const AppButton = React.memo(AppButtonComponent);

AppButton.displayName = "AppButton";

const DEFAULT_RADIUS = 30;
/** Half the compact minimum height: a pill at 44pt. */
const COMPACT_RADIUS = 22;

const styles = StyleSheet.create({
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 14, // Taller touch target
    paddingHorizontal: 32,
    borderRadius: DEFAULT_RADIUS, // Pill shape
    minHeight: 56, // Premium height
  },
  compactButton: {
    minHeight: 44, // DESIGN.md minimum touch target
    paddingVertical: theme.spacing.s,
    paddingHorizontal: theme.spacing.m,
    borderRadius: COMPACT_RADIUS,
  },
  text: {
    fontWeight: "500", // Medium
    letterSpacing: 0.5,
    // A long label or an enlarged text wraps instead of leaving the button.
    flexShrink: 1,
    textAlign: "center",
  },
  textWithIcon: {
    marginLeft: 8,
  },
  // Shadow helper for Primary button
  primaryShadow: {
    shadowColor: theme.colors.ffdBlue,
    shadowOffset: {
      width: 0,
      height: 4,
    },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
});

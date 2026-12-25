import type { PropsWithChildren } from "react";
import {
  Pressable,
  type GestureResponderEvent,
  type ViewStyle,
} from "react-native";
import { useTheme } from "../context/ThemeContext";

interface KeyboardToolbarButtonProps {
  accessibilityLabel: string;
  accessibilityHint: string;
  disabled?: boolean;
  onPress: (event: GestureResponderEvent) => void;
  rippleRadius?: number;
  style?: ViewStyle;
  testID: string;
}

/**
 * keyboard-controller hard-codes the spoken names of its three buttons in
 * English, with no prop to change them: VoiceOver said « Done » over a button
 * that reads « Terminé ». Keyed by the library's own label; an unknown one
 * (a future button) is passed through unchanged.
 */
const FRENCH: Partial<Record<string, { label: string; hint: string }>> = {
  Previous: { label: "Champ précédent", hint: "Passe au champ précédent" },
  Next: { label: "Champ suivant", hint: "Passe au champ suivant" },
  Done: { label: "Terminé", hint: "Ferme le clavier" },
};

/** Button of the bar above the keyboard, spoken in French. */
export const KeyboardToolbarButton = ({
  accessibilityLabel,
  accessibilityHint,
  children,
  disabled,
  onPress,
  rippleRadius = 18,
  style,
  testID,
}: PropsWithChildren<KeyboardToolbarButtonProps>) => {
  const { isDark } = useTheme();
  const french = FRENCH[accessibilityLabel];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={french?.label ?? accessibilityLabel}
      accessibilityHint={french?.hint ?? accessibilityHint}
      accessibilityState={{ disabled: disabled === true }}
      disabled={disabled}
      android_ripple={{
        color: isDark ? "#FFFFFF18" : "#00000018",
        borderless: true,
        radius: rippleRadius,
      }}
      onPress={onPress}
      style={({ pressed }) => [style, pressed && { opacity: 0.4 }]}
      testID={testID}
    >
      {children}
    </Pressable>
  );
};

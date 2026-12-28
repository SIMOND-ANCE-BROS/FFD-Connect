import type { LucideIcon } from "lucide-react-native";
import React from "react";
import { StyleSheet, TouchableOpacity, View } from "react-native";
import { useTheme } from "../../../context/ThemeContext";

interface HeaderIconButtonProps {
  Icon: LucideIcon;
  label: string;
  hint: string;
  onPress: () => void;
  /** Dot on the icon; say what it means in `label`. */
  dot?: "info" | "alert" | false;
  testID: string;
}

export function HeaderIconButton({
  Icon,
  label,
  hint,
  onPress,
  dot = false,
  testID,
}: HeaderIconButtonProps) {
  const { theme } = useTheme();
  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      testID={testID}
      style={styles.button}
    >
      <Icon size={24} color={theme.primary} />
      {dot && (
        <View
          testID={`${testID}-dot`}
          style={[
            styles.dot,
            {
              backgroundColor: dot === "alert" ? theme.danger : theme.primary,
              borderColor: theme.background,
            },
          ]}
        />
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  dot: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
  },
});

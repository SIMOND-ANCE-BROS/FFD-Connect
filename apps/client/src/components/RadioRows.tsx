import React from "react";
import { StyleSheet, TouchableOpacity, View } from "react-native";
import type { AppTheme } from "../context/ThemeContext";
import { joinA11yLabel } from "../utils/a11y";
import { AppText } from "./AppText";

export interface RadioOption<T extends string> {
  value: T;
  label: string;
  /** Second line (description). */
  detail?: string | null;
  /** Right-hand text (price). */
  aside?: string;
}

interface RadioRowsProps<T extends string> {
  theme: AppTheme;
  title: string;
  options: readonly RadioOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  testID: string;
}

/** Single choice shown as full-width rows, read as a radio group. */
export function RadioRows<T extends string>({
  theme,
  title,
  options,
  value,
  onChange,
  testID,
}: RadioRowsProps<T>) {
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={title}
      accessibilityHint="Un seul choix possible"
      style={styles.group}
      testID={testID}
    >
      <AppText variant="caption" style={{ color: theme.textSecondary }}>
        {title}
      </AppText>
      {options.map((option) => {
        const checked = option.value === value;
        return (
          <TouchableOpacity
            key={option.value}
            onPress={() => onChange(option.value)}
            accessibilityRole="radio"
            accessibilityState={{ checked }}
            accessibilityLabel={joinA11yLabel([
              option.label,
              option.aside,
              option.detail,
            ])}
            accessibilityHint={`Choisit ${option.label}`}
            testID={`${testID}-${option.value}`}
            style={[
              styles.row,
              { borderColor: checked ? theme.primary : theme.border },
            ]}
          >
            <View
              style={[
                styles.dot,
                { borderColor: checked ? theme.primary : theme.textSecondary },
              ]}
            >
              {checked && (
                <View
                  style={[styles.dotFill, { backgroundColor: theme.primary }]}
                />
              )}
            </View>
            <View style={styles.texts}>
              <AppText variant="body" style={{ color: theme.text }}>
                {option.label}
              </AppText>
              {option.detail ? (
                <AppText
                  variant="caption"
                  style={{ color: theme.textSecondary }}
                >
                  {option.detail}
                </AppText>
              ) : null}
            </View>
            {option.aside ? (
              <AppText variant="body" weight="bold" color={theme.text}>
                {option.aside}
              </AppText>
            ) : null}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 8, marginBottom: 16 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderRadius: 12,
  },
  dot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  dotFill: { width: 10, height: 10, borderRadius: 5 },
  texts: { flex: 1 },
});

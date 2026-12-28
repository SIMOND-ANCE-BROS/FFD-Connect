import React from "react";
import { StyleSheet, View } from "react-native";
import { AppText } from "../../../components/AppText";
import { FilterChip } from "../../../components/FilterChip";

interface ChipChoiceProps<T extends string> {
  title: string;
  options: readonly { value: T; label: string }[];
  isSelected: (value: T) => boolean;
  onPress: (value: T) => void;
  hint?: string;
  testID: string;
}

/** Titled row of chips. */
export function ChipChoice<T extends string>({
  title,
  options,
  isSelected,
  onPress,
  hint = "Choisit cette réponse",
  testID,
}: ChipChoiceProps<T>) {
  return (
    <View style={styles.group}>
      <AppText variant="caption">{title}</AppText>
      <View style={styles.chips}>
        {options.map(({ value, label }) => (
          <FilterChip
            key={value}
            label={label}
            selected={isSelected(value)}
            onPress={() => onPress(value)}
            accessibilityHint={hint}
            testID={`${testID}-${value}`}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 8, marginBottom: 16 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
});

/** Chips out of a record of labels. */
export const optionsOf = <T extends string>(labels: Record<T, string>) =>
  (Object.keys(labels) as T[]).map((value) => ({
    value,
    label: labels[value],
  }));

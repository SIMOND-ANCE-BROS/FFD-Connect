import React from "react";
import { ScrollView, StyleSheet } from "react-native";
import { FilterChip } from "../../../components/FilterChip";
import { useFederalEvents } from "../hooks/useFederalEvents";

interface Props {
  /** Null: every type. */
  value: string | null;
  onChange: (type: string | null) => void;
}

/** One chip per type of event in the calendar, none when there is no choice. */
export const FederalEventTypeFilter = ({ value, onChange }: Props) => {
  const { types } = useFederalEvents();
  if (types.length < 2) return null;
  // A type gone from the calendar no longer filters: see FederalEventsList.
  const selected = value !== null && types.includes(value) ? value : null;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={styles.scroll}
      contentContainerStyle={styles.chips}
      testID="federal-events-types"
    >
      <FilterChip
        label="Tous"
        selected={selected === null}
        onPress={() => onChange(null)}
        accessibilityHint="Affiche tous les événements"
        testID="federal-events-type-all"
      />
      {types.map((type) => (
        <FilterChip
          key={type}
          label={type}
          selected={selected === type}
          onPress={() => onChange(selected === type ? null : type)}
          testID={`federal-events-type-${type}`}
        />
      ))}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  scroll: { flexGrow: 0, marginBottom: 12 },
  // The vertical padding keeps the chips' extended touch area in the row.
  chips: { gap: 8, paddingHorizontal: 16, paddingVertical: 6 },
});

import React from "react";
import { StyleSheet, TouchableOpacity, View } from "react-native";
import { AppText } from "../../../components/AppText";
import { useTheme } from "../../../context/ThemeContext";
import type { TrackCorrectionStatus } from "../../../services/api/track-correction-api";
import { DancesUnavailable } from "../../../components/DancesUnavailable";
import { useDanceGroups } from "../../../stores/danceCatalog.store";
import { STATUS_LABELS } from "../utils/trackCorrections";

interface ChoiceChipProps {
  label: string;
  selected: boolean;
  onPress: () => void;
  testID: string;
  accessibilityHint: string;
}

/** Puce sélectionnable (motif, danse, filtre de statut). */
export const ChoiceChip = ({
  label,
  selected,
  onPress,
  testID,
  accessibilityHint,
}: ChoiceChipProps) => {
  const { theme, isDark } = useTheme();
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      testID={testID}
      onPress={onPress}
      // 44pt target: the pill itself is ~31pt high.
      hitSlop={{ top: 7, bottom: 7 }}
      style={[
        styles.chip,
        isDark ? styles.bgDarkChip : styles.bgLightChip,
        { borderColor: theme.border },
        selected && {
          backgroundColor: theme.primaryFill,
          borderColor: theme.primaryFill,
        },
      ]}
    >
      <AppText
        variant="caption"
        style={[
          styles.chipText,
          { color: theme.textSecondary },
          selected && [styles.textActive, { color: theme.onPrimary }],
        ]}
      >
        {label}
      </AppText>
    </TouchableOpacity>
  );
};

interface DanceChipsProps {
  value: string | null;
  onChange: (dance: string) => void;
  /** Préfixe des testID (`<prefix>-<danse>`). */
  testIDPrefix: string;
}

/** Choix de la danse : mêmes groupes et libellés que l'éditeur admin. */
export const DanceChips = ({
  value,
  onChange,
  testIDPrefix,
}: DanceChipsProps) => {
  const { theme } = useTheme();
  const groups = useDanceGroups();
  if (groups.length === 0) return <DancesUnavailable />;
  return (
    <>
      {groups.map((group) => (
        <View key={group.code}>
          <AppText
            variant="caption"
            style={[styles.groupLabel, { color: theme.textSecondary }]}
          >
            {group.label}
          </AppText>
          <View style={styles.grid}>
            {group.dances.map(({ code, label: dance }) => (
              <ChoiceChip
                key={code}
                label={dance}
                selected={value === dance}
                onPress={() => onChange(dance)}
                testID={`${testIDPrefix}-${dance}`}
                accessibilityHint="Choisit cette danse pour la musique"
              />
            ))}
          </View>
        </View>
      ))}
    </>
  );
};

/** Pastille de statut d'une proposition. */
export const StatusBadge = ({ status }: { status: TrackCorrectionStatus }) => {
  const { theme } = useTheme();
  // Text tones: the badge is only a light tint of them (AA, #22).
  const color =
    status === "APPROVED"
      ? theme.successText
      : status === "REJECTED"
        ? theme.dangerText
        : theme.warningText;
  return (
    <View
      style={[styles.badge, { backgroundColor: `${color}22` }]}
      testID={`correction-status-${status}`}
      accessible
      accessibilityLabel={`Statut : ${STATUS_LABELS[status]}`}
      accessibilityHint="Statut de la proposition de correction"
    >
      <AppText variant="caption" style={[styles.badgeText, { color }]}>
        {STATUS_LABELS[status]}
      </AppText>
    </View>
  );
};

export const chipStyles = StyleSheet.create({
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 5,
  },
});

const styles = StyleSheet.create({
  grid: chipStyles.grid,
  groupLabel: {
    fontSize: 13,
    fontWeight: "600",
    marginTop: 8,
    marginBottom: 2,
    opacity: 0.8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 15,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 13,
  },
  bgDarkChip: { backgroundColor: "#333" },
  bgLightChip: { backgroundColor: "#E0E0E0" },
  textActive: { fontWeight: "bold" },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 10,
    alignSelf: "flex-start",
  },
  badgeText: {
    fontSize: 13,
    fontWeight: "700",
  },
});

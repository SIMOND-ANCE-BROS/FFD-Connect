import { Heart, X } from "lucide-react-native";
import React from "react";
import { StyleSheet, TouchableOpacity, View } from "react-native";
import { AppText } from "../../../components/AppText";
import { useTheme } from "../../../context/ThemeContext";
import { useAnnounce } from "../../../hooks/useAnnounce";

/** « Passer » and « Danser ensemble », under a profile. */
export function ChoiceButtons({
  displayName,
  onChoose,
  disabled = false,
}: {
  displayName: string;
  disabled?: boolean;
  onChoose: (liked: boolean) => void;
}) {
  const { theme } = useTheme();
  return (
    <View style={styles.row}>
      <TouchableOpacity
        onPress={() => onChoose(false)}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        accessibilityLabel={`Passer le profil de ${displayName}`}
        accessibilityHint="La personne n'est pas prévenue"
        testID="partner-pass"
        style={styles.item}
      >
        <View
          style={[
            styles.circle,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <X size={28} color={theme.textSecondary} />
        </View>
        <AppText variant="caption">Passer</AppText>
      </TouchableOpacity>
      <TouchableOpacity
        onPress={() => onChoose(true)}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        accessibilityLabel={`Danser avec ${displayName}`}
        accessibilityHint="La discussion s'ouvre si la personne vous choisit aussi"
        testID="partner-like"
        style={styles.item}
      >
        <View
          style={[
            styles.circle,
            {
              backgroundColor: theme.primaryFill,
              borderColor: theme.primaryFill,
            },
          ]}
        >
          <Heart size={28} color={theme.onPrimary} />
        </View>
        <AppText variant="caption">Danser ensemble</AppText>
      </TouchableOpacity>
    </View>
  );
}

/** Why the last choice could not be sent. */
export function ChoiceError({ text }: { text: string | null }) {
  const { theme } = useTheme();
  useAnnounce(text);
  if (!text) return null;
  return (
    <AppText
      variant="caption"
      align="center"
      color={theme.dangerText}
      accessibilityLiveRegion="polite"
      style={styles.error}
      testID="partner-choice-error"
    >
      {text}
    </AppText>
  );
}

const styles = StyleSheet.create({
  error: { marginTop: 8 },
  row: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 32,
    paddingVertical: 12,
  },
  item: { alignItems: "center", gap: 6, minWidth: 110 },
  circle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});

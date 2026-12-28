import { ChevronRight, HeartHandshake } from "lucide-react-native";
import React from "react";
import { StyleSheet, TouchableOpacity, View } from "react-native";
import { AppText } from "../../../components/AppText";
import { useTheme } from "../../../context/ThemeContext";
import { useMyPartnerProfile } from "../hooks/usePartnerSearch";

/**
 * Way into the partner search, in the Career tab (#8). Shown only once the
 * server has answered, and never to a minor.
 */
export function PartnerSearchEntry({ onPress }: { onPress: () => void }) {
  const { theme } = useTheme();
  const { data } = useMyPartnerProfile();
  if (!data || data.refusal === "MINOR" || data.refusal === "NOT_LICENSEE") {
    return null;
  }
  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Chercher un partenaire"
      accessibilityHint="Ouvre la recherche entre licenciés adultes"
      testID="partner-search-entry"
      style={[
        styles.row,
        { backgroundColor: theme.surface, borderColor: theme.border },
      ]}
    >
      <HeartHandshake size={24} color={theme.primary} />
      <View style={styles.texts}>
        <AppText variant="body" weight="600">
          Chercher un partenaire
        </AppText>
        <AppText variant="caption">Entre licenciés adultes</AppText>
      </View>
      <ChevronRight size={20} color={theme.textSecondary} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 56,
    padding: 14,
    marginBottom: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  texts: { flex: 1 },
});

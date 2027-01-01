import React from "react";
import { StyleSheet, View } from "react-native";
import { AppButton } from "../../../components/AppButton";
import { AppText } from "../../../components/AppText";
import { useTheme } from "../../../context/ThemeContext";
import { useAnnounce } from "../../../hooks/useAnnounce";
import {
  formatParisShortDate,
  formatParisTime,
} from "../../competitions/utils/competitionCard";

/** Instead of "Aucun…" after a failed load: the list is unknown, not empty. */
export const NOT_LOADED = "Non disponible pour le moment.";

/** Above the copy kept on the phone, which has no partner (#1542). */
export const savedCareerMessage = (savedAt: number) => {
  const iso = new Date(savedAt).toISOString();
  return `Voici votre carrière telle qu’elle était le ${formatParisShortDate(iso)} à ${formatParisTime(iso)}. Les partenaires reviendront avec le réseau.`;
};

interface CareerLoadErrorProps {
  message: string;
  onRetry: () => void;
}

/** Shown above the career sections when the last load failed. */
export const CareerLoadError = ({ message, onRetry }: CareerLoadErrorProps) => {
  const { theme } = useTheme();
  useAnnounce(message);
  return (
    <View style={styles.container} testID="career-load-error">
      <AppText
        variant="body"
        accessibilityLiveRegion="polite"
        style={{ color: theme.textSecondary }}
      >
        {message}
      </AppText>
      <AppButton
        title="Réessayer"
        variant="outline"
        size="compact"
        onPress={onRetry}
        testID="career-retry"
        accessibilityLabel="Réessayer de charger la carrière"
        accessibilityHint="Recharge les partenariats, les compétitions et les résultats"
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { alignItems: "flex-start", gap: 8, marginBottom: 16 },
});

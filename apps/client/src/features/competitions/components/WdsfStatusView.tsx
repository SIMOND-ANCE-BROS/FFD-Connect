import React from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { AppButton } from "../../../components/AppButton";
import { AppText } from "../../../components/AppText";
import { useTheme } from "../../../context/ThemeContext";

interface Props {
  isLoading: boolean;
  isUnavailable: boolean;
  /** Shown when there is neither loading nor failure. */
  emptyMessage: string;
  onRetry: () => void;
}

/** Loading, failure or empty state of a WDSF screen. */
export const WdsfStatusView = ({
  isLoading,
  isUnavailable,
  emptyMessage,
  onRetry,
}: Props) => {
  const { theme } = useTheme();
  if (isLoading) {
    return (
      <View style={styles.container} testID="wdsf-loading">
        <ActivityIndicator size="large" color={theme.primary} />
        <AppText variant="body" align="center" color={theme.textSecondary}>
          Lecture des données de la WDSF. La première fois, cela peut prendre
          une trentaine de secondes.
        </AppText>
      </View>
    );
  }
  if (isUnavailable) {
    return (
      <View style={styles.container} testID="wdsf-unavailable">
        <AppText variant="h3" align="center" color={theme.text}>
          WDSF indisponible
        </AppText>
        <AppText variant="body" align="center" color={theme.textSecondary}>
          Les données internationales ne répondent pas pour le moment. Réessayez
          dans une minute.
        </AppText>
        <AppButton title="Réessayer" onPress={onRetry} />
      </View>
    );
  }
  return (
    <View style={styles.container}>
      <AppText variant="body" align="center" color={theme.textSecondary}>
        {emptyMessage}
      </AppText>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { padding: 40, alignItems: "center", gap: 16 },
});

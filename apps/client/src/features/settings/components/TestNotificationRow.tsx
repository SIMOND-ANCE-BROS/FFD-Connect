import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { AppButton } from "../../../components/AppButton";
import type { AppTheme } from "../../../context/ThemeContext";
import { useAnnounce } from "../../../hooks/useAnnounce";
import { useTestNotification } from "../hooks/useTestNotification";
import { styles } from "./settings.styles";

/** Last row of the « Notifications » card: checks that this phone gets pushes. */
export const TestNotificationRow: React.FC<{ theme: AppTheme }> = ({
  theme,
}) => {
  const { available, sending, outcome, send } = useTestNotification();
  useAnnounce(outcome?.message);
  if (!available) return null;

  return (
    <View
      style={[
        rowStyles.container,
        styles.borderTop,
        { borderTopColor: theme.border },
      ]}
    >
      <AppButton
        title="Envoyer une notification d’essai"
        variant="outline"
        size="compact"
        loading={sending}
        disabled={sending}
        onPress={() => {
          void send();
        }}
        testID="test-notification-button"
        accessibilityLabel="Envoyer une notification d’essai"
        accessibilityHint="Envoie une notification à vos téléphones pour vérifier qu’ils la reçoivent"
      />
      {outcome ? (
        <Text
          testID="test-notification-outcome"
          accessibilityRole={outcome.ok ? undefined : "alert"}
          accessibilityLiveRegion="polite"
          style={[
            styles.rowSubtext,
            { color: outcome.ok ? theme.textSecondary : theme.dangerText },
          ]}
        >
          {outcome.message}
        </Text>
      ) : null}
    </View>
  );
};

const rowStyles = StyleSheet.create({
  container: { paddingVertical: 12, paddingHorizontal: 16, gap: 8 },
});

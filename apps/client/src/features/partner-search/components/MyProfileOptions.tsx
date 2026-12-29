import React from "react";
import { Alert, StyleSheet, View } from "react-native";
import { AppButton } from "../../../components/AppButton";
import { AppText } from "../../../components/AppText";
import { useTheme } from "../../../context/ThemeContext";
import {
  useMyPartnerProfileActions,
  usePartnerBlocks,
} from "../hooks/usePartnerSearch";

/** People I blocked, and the way out of the partner search. */
export function MyProfileOptions({
  canUnblock,
  onRemoved,
}: {
  canUnblock: boolean;
  onRemoved: () => void;
}) {
  const { theme } = useTheme();
  const { query, unblock } = usePartnerBlocks(canUnblock);
  const { remove } = useMyPartnerProfileActions();
  const blocks = query.data ?? [];
  const alertError = (e: Error) => Alert.alert("Erreur", e.message);

  const confirmRemove = () =>
    Alert.alert(
      "Supprimer mon profil ?",
      "Votre profil et vos photos sont effacés et vos discussions sont fermées. Votre compte FFD Connect n'est pas touché.",
      [
        { text: "Annuler", style: "cancel" },
        {
          text: "Supprimer",
          style: "destructive",
          onPress: () => {
            remove.mutateAsync().then(onRemoved).catch(alertError);
          },
        },
      ],
    );

  return (
    <View style={styles.box}>
      {blocks.length > 0 && (
        <View testID="partner-blocks">
          <AppText variant="h3" accessibilityRole="header">
            Personnes bloquées
          </AppText>
          {blocks.map(({ id, displayName }) => (
            <View
              key={id}
              style={[styles.row, { borderBottomColor: theme.border }]}
            >
              <AppText variant="body" style={styles.name}>
                {displayName}
              </AppText>
              <AppButton
                title="Débloquer"
                variant="outline"
                size="compact"
                disabled={unblock.isPending}
                onPress={() => {
                  unblock.mutateAsync(id).catch(alertError);
                }}
                accessibilityLabel={`Débloquer ${displayName}`}
                accessibilityHint="Vous pourrez de nouveau vous voir dans la recherche"
                testID={`partner-unblock-${id}`}
              />
            </View>
          ))}
        </View>
      )}
      <AppButton
        title="Supprimer mon profil"
        variant="outline"
        onPress={confirmRemove}
        loading={remove.isPending}
        accessibilityHint="Demande une confirmation"
        testID="partner-profile-remove"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 24 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 60,
    borderBottomWidth: 1,
  },
  name: { flex: 1 },
});

import { ClipboardCheck, Music } from "lucide-react-native";
import React from "react";
import { StyleSheet, View } from "react-native";
import { AppText } from "../../../components/AppText";
import { AppTheme } from "../../../context/ThemeContext";
import { SettingsRow } from "../../settings/components/SettingsRow";
import { usePendingTrackCorrectionsCount } from "../hooks/useTrackCorrections";

interface TrackCorrectionsSettingsSectionProps {
  theme: AppTheme;
  isAdmin: boolean;
  onOpenMine: () => void;
  onOpenReview: () => void;
}

/**
 * Lignes « corrections de musiques » des réglages : suivi de ses propositions
 * pour tout compte connecté, et file de modération (avec badge) pour l'admin.
 */
export const TrackCorrectionsSettingsSection = ({
  theme,
  isAdmin,
  onOpenMine,
  onOpenReview,
}: TrackCorrectionsSettingsSectionProps) => {
  const pendingCount = usePendingTrackCorrectionsCount(isAdmin);

  return (
    <>
      {isAdmin && (
        <SettingsRow
          theme={theme}
          icon={ClipboardCheck}
          label="Corrections à valider"
          accessibilityLabel={
            pendingCount > 0
              ? `Corrections à valider, ${pendingCount} en attente`
              : "Corrections à valider"
          }
          accessibilityHint="Ouvre la file de validation des corrections de musiques"
          onPress={onOpenReview}
          testID="settings-track-corrections-review"
          right={
            pendingCount > 0 ? (
              <View
                style={[local.badge, { backgroundColor: theme.danger }]}
                testID="settings-track-corrections-badge"
              >
                {/* Fixed-height pill: cap Dynamic Type (count is in the label). */}
                <AppText
                  variant="caption"
                  style={local.badgeText}
                  maxFontSizeMultiplier={1.3}
                >
                  {pendingCount > 99 ? "99+" : pendingCount}
                </AppText>
              </View>
            ) : null
          }
        />
      )}
      <SettingsRow
        theme={theme}
        icon={Music}
        label="Mes corrections de musiques"
        accessibilityHint="Affiche le suivi de vos propositions de correction de musiques"
        onPress={onOpenMine}
        testID="settings-my-track-corrections"
      />
    </>
  );
};

const local = StyleSheet.create({
  badge: {
    minWidth: 22,
    minHeight: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { color: "#FFF", fontSize: 13, fontWeight: "700" },
});

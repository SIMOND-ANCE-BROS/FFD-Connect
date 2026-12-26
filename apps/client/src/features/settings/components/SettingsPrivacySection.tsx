import { BarChart3, Download, Trash2 } from "lucide-react-native";
import React, { type RefObject } from "react";
import { Switch, View, type ViewInstance } from "react-native";
import { AppText } from "../../../components/AppText";
import { AppTheme } from "../../../context/ThemeContext";
import { styles } from "./settings.styles";
import { SettingsRow } from "./SettingsRow";

interface SettingsPrivacySectionProps {
  theme: AppTheme;
  /** Invité : pas de compte → pas d'export ni de suppression. */
  isGuest: boolean;
  exporting: boolean;
  onExportData: () => void;
  onDeleteAccount: () => void;
  /** Mesure d'audience anonyme (lot 5) ; null pendant le chargement. */
  usageEnabled: boolean | null;
  onToggleUsage: (on: boolean) => void;
  /** Receives the screen-reader focus back when the deletion modal closes. */
  deleteAccountRef?: RefObject<ViewInstance | null>;
}

/**
 * Page « Confidentialité et données » (#424) : mesure d'audience et droits
 * RGPD (export, suppression de compte).
 */
export const SettingsPrivacySection: React.FC<SettingsPrivacySectionProps> = ({
  theme,
  isGuest,
  exporting,
  onExportData,
  onDeleteAccount,
  usageEnabled,
  onToggleUsage,
  deleteAccountRef,
}) => (
  <View style={[styles.card, { backgroundColor: theme.surface }]}>
    {usageEnabled !== null && (
      <View style={styles.row}>
        <View style={[styles.rowLeft, { flex: 1 }]}>
          <View
            style={[styles.iconBox, { backgroundColor: `${theme.primary}1A` }]}
          >
            <BarChart3 size={20} color={theme.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <AppText
              variant="body"
              style={[styles.rowLabel, { color: theme.text }]}
            >
              Mesure d'audience anonyme
            </AppText>
            <AppText variant="caption" color={theme.textSecondary}>
              Statistiques d'usage anonymes, sans lien avec votre compte.
            </AppText>
          </View>
        </View>
        <Switch
          testID="settings-usage-switch"
          value={usageEnabled}
          onValueChange={onToggleUsage}
          accessibilityLabel="Mesure d'audience anonyme"
          accessibilityHint="Active ou désactive les statistiques d'usage anonymes"
        />
      </View>
    )}

    {!isGuest && (
      <>
        <SettingsRow
          theme={theme}
          icon={Download}
          label="Exporter mes données"
          first={usageEnabled === null}
          busy={exporting}
          onPress={onExportData}
          accessibilityHint="Télécharge toutes vos données personnelles au format JSON (RGPD)"
          testID="settings-export-data-button"
        />
        <SettingsRow
          theme={theme}
          icon={Trash2}
          label="Supprimer mon compte"
          danger
          onPress={onDeleteAccount}
          accessibilityHint="Supprime définitivement votre compte et vos données (irréversible)"
          testID="settings-delete-account-button"
          rowRef={deleteAccountRef}
        />
      </>
    )}
  </View>
);

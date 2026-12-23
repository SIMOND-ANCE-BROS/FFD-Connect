import { AlertTriangle, CalendarCheck } from "lucide-react-native";
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { AppText } from "../../../components/AppText";
import { useTheme } from "../../../context/ThemeContext";
import {
  computeLicenseExpiry,
  formatLicenseExpiryCountdown,
  isSummerRenewalOpen,
} from "../utils/licenseExpiry";

interface LicenseExpiryBannerProps {
  /** Date d'expiration ISO brute (pas la chaîne `validUntil` déjà formatée). */
  validUntil: string | Date | null | undefined;
  /** Action au tap (typiquement : naviguer vers le renouvellement). */
  onPress?: () => void;
  /** Date de référence, injectable pour les tests. */
  now?: Date;
  testID?: string;
}

/**
 * Bannière d'alerte affichée quand la licence expire bientôt ou est expirée
 * (MVP-5), ou dès le 1er juillet pour ouvrir le renouvellement de la saison
 * suivante (#1130). Ne rend rien sinon tant que la licence est valide
 * (> 30 jours).
 * Couleurs sémantiques : orange ≤30j, rouge ≤7j, gris expirée,
 * couleur principale pour la campagne d'été (information, pas une alerte).
 */
export const LicenseExpiryBanner: React.FC<LicenseExpiryBannerProps> = ({
  validUntil,
  onPress,
  now,
  testID,
}) => {
  const { theme } = useTheme();
  const { status, days } = computeLicenseExpiry(validUntil, now);

  const campaign = status === "valid" && isSummerRenewalOpen(validUntil, now);
  if (status === "valid" && !campaign) return null;

  // Expirée ou urgente (≤ 7 j) → rouge ; sinon (≤ 30 j) → orange.
  const isUrgent = status === "urgent" || status === "expired";
  // Fill tone for the tint/border, darker "text" tone for the icon and message
  // so they stay AA on the tinted background (#22).
  const alertColor = isUrgent ? theme.danger : theme.warning;
  const alertInkColor = isUrgent ? theme.dangerText : theme.warningText;
  const color = campaign ? theme.primary : alertColor;
  const inkColor = campaign ? theme.primary : alertInkColor;
  const Icon = campaign ? CalendarCheck : AlertTriangle;

  const expiryMessage =
    status === "expired"
      ? "Votre licence a expiré"
      : formatLicenseExpiryCountdown(days ?? 0);
  const message = campaign
    ? "Le renouvellement pour la saison prochaine est ouvert"
    : expiryMessage;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={message}
      accessibilityHint="Ouvre le renouvellement de licence"
      onPress={onPress}
      testID={testID ?? "license-expiry-banner"}
      style={[
        styles.container,
        // Fond teinté ~10% de la couleur sémantique (hex 6 → 8 chiffres).
        { backgroundColor: `${color}1A`, borderColor: color },
      ]}
    >
      <Icon size={20} color={inkColor} />
      <View style={styles.textWrap}>
        <AppText variant="body" weight="600" color={inkColor}>
          {message}
        </AppText>
        <AppText variant="caption" color={theme.textSecondary}>
          Appuyez pour renouveler
        </AppText>
      </View>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginHorizontal: 16,
    marginBottom: 12,
  },
  textWrap: { flex: 1 },
});

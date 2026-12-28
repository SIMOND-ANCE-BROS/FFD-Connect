import { FileCheck2, Hourglass } from "lucide-react-native";
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { AppText } from "../../../components/AppText";
import { useTheme } from "../../../context/ThemeContext";
import { useLicenseClaim } from "../hooks/useLicenseClaim";
import { claimBannerCopy } from "../utils/licenseClaimCopy";

interface LicenseClaimBannerProps {
  /** On tap: open the proof screen. */
  onPress: () => void;
}

/**
 * Shown in place of the licence card to a licensee without a licence (#987):
 * signing up no longer links one, the attestation does.
 */
export const LicenseClaimBanner: React.FC<LicenseClaimBannerProps> = ({
  onPress,
}) => {
  const { theme } = useTheme();
  const { claim } = useLicenseClaim();
  const { title, hint } = claimBannerCopy(claim);
  const Icon = claim?.status === "PENDING" ? Hourglass : FileCheck2;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={hint}
      onPress={onPress}
      testID="license-claim-banner"
      style={[
        styles.container,
        // ~10% tint of the primary colour (6 → 8 hex digits).
        { backgroundColor: `${theme.primary}1A`, borderColor: theme.primary },
      ]}
    >
      <Icon size={20} color={theme.primary} />
      <View style={styles.textWrap}>
        <AppText variant="body" weight="600" color={theme.primaryText}>
          {title}
        </AppText>
        <AppText variant="caption" color={theme.textSecondary}>
          {hint}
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

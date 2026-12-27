import React, { useEffect } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";
import { SvgXml } from "react-native-svg";
import { AppText } from "../../../components/AppText";
import { useTheme } from "../../../context/ThemeContext";
import { announce } from "../../../utils/announce";
import { useWalletPass } from "../hooks/useWalletPass";
import {
  GOOGLE_WALLET_BUTTON_SIZE,
  GOOGLE_WALLET_BUTTON_SVG,
} from "./googleWalletButtonSvg";
import type { LicenseUser } from "./LicenseCard";

/** Same words as Google's artwork, for screen readers. */
export const ADD_TO_GOOGLE_WALLET_LABEL = "Ajouter au Google Wallet";
export const GOOGLE_WALLET_OFFLINE_HINT =
  "L'ajout à Google Wallet nécessite une connexion. Votre E-Licence reste utilisable hors ligne dans l'app.";
/** Unlike Apple's, adding the pass again updates the one already there. */
export const GOOGLE_WALLET_REFRESH_HINT =
  "Après un changement de licence ou de discipline, ajoutez de nouveau votre pass pour le mettre à jour.";

interface AddToGoogleWalletButtonProps {
  /** The FFD license shown on the screen. */
  license: LicenseUser | null | undefined;
  /** True when the license comes from the offline snapshot. */
  servedFromSnapshot: boolean;
}

/**
 * "Add to Google Wallet" (#166), with Google's own button artwork as its
 * guidelines require. Renders nothing outside Android, when the server cannot
 * issue the pass (not set up, minor holder), or without a valid license.
 */
export const AddToGoogleWalletButton: React.FC<
  AddToGoogleWalletButtonProps
> = ({ license, servedFromSnapshot }) => {
  const { theme } = useTheme();
  const { state, addToWallet } = useWalletPass("google", license, {
    servedFromSnapshot,
  });
  const disabled = state.offline || state.loading;
  const error = state.offline ? null : state.error;

  useEffect(() => {
    if (error) announce(error);
  }, [error]);

  if (!state.visible) return null;

  return (
    <View style={styles.container} testID="google-wallet-section">
      <TouchableOpacity
        onPress={() => {
          void addToWallet();
        }}
        disabled={disabled}
        testID="license-google-wallet-button"
        accessibilityRole="button"
        accessibilityLabel={ADD_TO_GOOGLE_WALLET_LABEL}
        accessibilityHint={
          state.offline
            ? GOOGLE_WALLET_OFFLINE_HINT
            : "Ouvre Google Wallet, qui propose d'ajouter votre licence"
        }
        accessibilityState={{ disabled, busy: state.loading }}
        style={disabled ? styles.disabled : undefined}
      >
        <SvgXml xml={GOOGLE_WALLET_BUTTON_SVG} {...GOOGLE_WALLET_BUTTON_SIZE} />
      </TouchableOpacity>
      {state.loading ? (
        <ActivityIndicator
          style={styles.message}
          color={theme.primary}
          testID="license-google-wallet-loading"
        />
      ) : null}
      <AppText
        variant="caption"
        color={error ? theme.danger : theme.textSecondary}
        align="center"
        style={styles.message}
        testID="license-google-wallet-message"
        accessibilityRole={error ? "alert" : undefined}
      >
        {error ??
          (state.offline
            ? GOOGLE_WALLET_OFFLINE_HINT
            : GOOGLE_WALLET_REFRESH_HINT)}
      </AppText>
    </View>
  );
};

const styles = StyleSheet.create({
  // No side padding here: the artwork must stay at least 48 dp high, so it is
  // never scaled down, and it just fits the narrowest phones (320 dp).
  container: {
    alignItems: "center",
    marginTop: 16,
  },
  disabled: {
    opacity: 0.5,
  },
  message: {
    marginTop: 8,
    paddingHorizontal: 20,
  },
});

import { Key, ScanFace } from "lucide-react-native";
import React, { type RefObject } from "react";
import { Switch, View, type ViewInstance } from "react-native";
import { AppText } from "../../../components/AppText";
import { AppTheme } from "../../../context/ThemeContext";
import { styles } from "./settings.styles";
import { SettingsRow } from "./SettingsRow";

/** Security rows of the « Compte » card (never shown to a guest). */
interface SettingsSecuritySectionProps {
  theme: AppTheme;
  biometryType: string | undefined;
  biometricsEnabled: boolean;
  toggleBiometrics: (value: boolean) => void;
  isFaceId: boolean;
  onChangePassword: () => void;
  /** Receives the screen-reader focus back when the modal closes. */
  changePasswordRef?: RefObject<ViewInstance | null>;
}

export const SettingsSecuritySection: React.FC<
  SettingsSecuritySectionProps
> = ({
  theme,
  biometryType,
  biometricsEnabled,
  toggleBiometrics,
  isFaceId,
  onChangePassword,
  changePasswordRef,
}) => {
  return (
    <>
      <SettingsRow
        theme={theme}
        icon={Key}
        label="Changer le mot de passe"
        first
        onPress={onChangePassword}
        accessibilityHint="Ouvre la modale pour changer le mot de passe"
        testID="settings-change-password-button"
        rowRef={changePasswordRef}
      />
      {/* Biometrics */}
      {biometryType && (
        <View
          style={[
            styles.row,
            styles.borderTop,
            { borderTopColor: theme.border },
          ]}
        >
          <View style={[styles.rowLeft, styles.rowLeftFlexible]}>
            <View
              style={[
                styles.iconBox,
                { backgroundColor: `${theme.primary}1A` },
              ]}
            >
              <ScanFace size={20} color={theme.primary} />
            </View>
            <AppText
              variant="body"
              style={[
                styles.rowLabel,
                styles.rowTextContent,
                { color: theme.text },
              ]}
            >
              {isFaceId ? "Connexion avec Face ID" : "Connexion biométrique"}
            </AppText>
          </View>
          <Switch
            trackColor={{
              false: "#767577",
              true: theme.primary,
            }}
            thumbColor={biometricsEnabled ? "#fff" : "#f4f3f4"}
            ios_backgroundColor="#3e3e3e"
            onValueChange={toggleBiometrics}
            value={biometricsEnabled}
            testID="settings-biometrics-switch"
            accessibilityLabel={
              isFaceId ? "Connexion avec Face ID" : "Connexion biométrique"
            }
            accessibilityHint="Active ou désactive la connexion biométrique"
          />
        </View>
      )}
    </>
  );
};

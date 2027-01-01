import { fireEvent, render } from "@testing-library/react-native";
import React, { createRef } from "react";
import type { ViewInstance } from "react-native";
import { SettingsClubSection } from "../SettingsClubSection";
import { SettingsPrivacySection } from "../SettingsPrivacySection";
import { SettingsProfileSection } from "../SettingsProfileSection";
import { SettingsSecuritySection } from "../SettingsSecuritySection";
import { SettingsGroup, SettingsRow } from "../SettingsRow";
import { Info } from "lucide-react-native";

// The sections now render AppText, which reads the theme context.
jest.mock("../../../../context/ThemeContext", () => ({
  useTheme: () => ({
    theme: { text: "#111111", textSecondary: "#555555" },
    isDark: false,
  }),
}));

// Screen-reader contract of the settings sections (RGAA, issue #22).

const theme = {
  textSecondary: "#666",
  surface: "#fff",
  text: "#000",
  border: "#ddd",
  primary: "#00f",
  background: "#fafafa",
} as never;

describe("Settings sections accessibility", () => {
  it("exposes a group title as a heading and reads a row as one button", async () => {
    const onPress = jest.fn();
    const { getByRole } = await render(
      <SettingsGroup theme={theme} title="Aide">
        <SettingsRow
          theme={theme}
          icon={Info}
          label="À propos de l'app"
          detail="Version 0.3.2"
          onPress={onPress}
          accessibilityHint="Affiche la version"
          testID="row"
        />
      </SettingsGroup>,
    );
    expect(getByRole("header", { name: "Aide" })).toBeTruthy();
    await fireEvent.press(
      getByRole("button", { name: "À propos de l'app, Version 0.3.2" }),
    );
    expect(onPress).toHaveBeenCalled();
  });

  it("names the security controls and keeps their testIDs", async () => {
    const onChangePassword = jest.fn();
    const changePasswordRef = createRef<ViewInstance>();
    const { getByRole, getByLabelText } = await render(
      <SettingsSecuritySection
        theme={theme}
        biometryType="FaceID"
        biometricsEnabled={false}
        toggleBiometrics={jest.fn()}
        isFaceId
        onChangePassword={onChangePassword}
        changePasswordRef={changePasswordRef}
      />,
    );
    const button = getByRole("button", { name: "Changer le mot de passe" });
    expect(button.props.testID).toBe("settings-change-password-button");
    await fireEvent.press(button);
    expect(onChangePassword).toHaveBeenCalled();
    // The row is the focus target once the modal closes.
    expect(changePasswordRef.current).not.toBeNull();
    expect(getByLabelText("Connexion avec Face ID").props.testID).toBe(
      "settings-biometrics-switch",
    );
  });

  it("attaches the focus-return ref to the delete-account row", async () => {
    const deleteAccountRef = createRef<ViewInstance>();
    const { getByRole } = await render(
      <SettingsPrivacySection
        theme={theme}
        isGuest={false}
        exporting
        onExportData={jest.fn()}
        onDeleteAccount={jest.fn()}
        usageEnabled={null}
        onToggleUsage={jest.fn()}
        deleteAccountRef={deleteAccountRef}
      />,
    );
    expect(deleteAccountRef.current).not.toBeNull();
    // Export in progress is announced as busy.
    expect(
      getByRole("button", { name: "Exporter mes données" }).props
        .accessibilityState,
    ).toEqual({ disabled: true, busy: true });
  });

  it("reads the registration policies as radio buttons with their state", async () => {
    const onSet = jest.fn().mockResolvedValue(undefined);
    const { getByRole, getAllByRole } = await render(
      <SettingsClubSection
        theme={theme}
        registrationPolicy="MEMBER_VALIDATION"
        handleSetRegistrationPolicy={onSet}
        helloAssoStatus={null}
        paymentProviderStatus={null}
        onSelectPaymentProvider={jest.fn().mockResolvedValue(undefined)}
        onOpenHelloAsso={jest.fn()}
        onDisconnectHelloAsso={jest.fn()}
      />,
    );
    expect(getAllByRole("radio")).toHaveLength(3);
    const selected = getByRole("radio", {
      name: "Membre (avec validation), Les membres s'inscrivent, le club valide.",
    });
    expect(selected.props.accessibilityState).toEqual({ checked: true });
    expect(selected.props.testID).toBe("settings-reg-policy-MEMBER_VALIDATION");
    await fireEvent.press(
      getByRole("radio", {
        name: "Club uniquement, Seul le club peut inscrire les membres.",
      }),
    );
    expect(onSet).toHaveBeenCalledWith("CLUB_ONLY");
    expect(
      getByRole("button", {
        name: "Connecteur de paiement : HelloAsso, non configuré",
      }),
    ).toBeTruthy();
  });

  it("does not read the photo caption twice", async () => {
    const { getByRole, queryByText } = await render(
      <SettingsProfileSection
        theme={theme}
        role="LICENSEE"
        photoUri={null}
        clubLogoUri={null}
        onSelectPhoto={jest.fn()}
        onSelectClubLogo={jest.fn()}
      />,
    );
    expect(
      getByRole("button", { name: "Changer ma photo de profil" }),
    ).toBeTruthy();
    expect(queryByText("Modifier ma photo")).toBeNull();
    expect(
      queryByText("Modifier ma photo", { includeHiddenElements: true }),
    ).toBeTruthy();
  });
});

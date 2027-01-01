import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Platform, type ViewInstance } from "react-native";
import type { RootStackParamList } from "../../../navigation/types";
import { useNotificationPreferencesStore } from "../../../stores";
import { useAuthStore } from "../../../stores/auth.store";
import { useRestoreFocusOnClose } from "../../../utils/a11yFocus";
import { useTheme } from "../../../context/ThemeContext";
import { DeleteAccountModal } from "../components/DeleteAccountModal";
import { HelloAssoModal } from "../components/HelloAssoModal";
import { SettingsAboutPage } from "../components/SettingsAboutPage";
import { SettingsClubDisciplinesSection } from "../components/SettingsClubDisciplinesSection";
import { SettingsClubSection } from "../components/SettingsClubSection";
import { SettingsFiltersSection } from "../components/SettingsFiltersSection";
import { SettingsInterfaceSection } from "../components/SettingsInterfaceSection";
import { SettingsNotificationsSection } from "../components/SettingsNotificationsSection";
import { SettingsPageLayout } from "../components/SettingsPageLayout";
import { SettingsPrivacySection } from "../components/SettingsPrivacySection";
import { useSettingsLogic } from "../hooks/useSettingsLogic";
import {
  exportAndShareMyData,
  saveMyDataOnPhone,
} from "../services/PrivacyService";
import { SETTINGS_PAGE_TITLES } from "../utils/settingsPages";

type Props = NativeStackScreenProps<RootStackParamList, "SettingsPage">;

const NotificationsPage = () => {
  const { theme } = useTheme();
  const { preferences, loading, pending, error, load, setPreference } =
    useNotificationPreferencesStore();

  // The settings home loads them; retried here when it could not.
  const isEmpty = preferences.length === 0;
  useEffect(() => {
    if (isEmpty) void load();
  }, [isEmpty, load]);

  return (
    <SettingsNotificationsSection
      theme={theme}
      preferences={preferences}
      loading={loading}
      pending={pending}
      error={error}
      onToggle={(type, enabled) => {
        void setPreference(type, enabled);
      }}
    />
  );
};

const DisplayPage = () => {
  const { state, actions } = useSettingsLogic({ syncProfile: false });
  const space = useAuthStore((s) => s.role);
  return (
    <>
      <SettingsInterfaceSection
        theme={state.currentTheme}
        preference={state.preference}
        handleSetTheme={actions.handleSetTheme}
        animationsEnabled={state.animationsEnabled}
        handleToggleAnimations={actions.handleToggleAnimations}
      />
      {space === "LICENSEE" && (
        <SettingsFiltersSection
          theme={state.currentTheme}
          defaultFilter={state.defaultFilter}
          handleSetLibraryFilter={actions.handleSetLibraryFilter}
          defaultCompetitionScope={state.defaultCompetitionScope}
          handleSetCompetitionScope={actions.handleSetCompetitionScope}
          defaultCompetitionStatus={state.defaultCompetitionStatus}
          handleSetCompetitionStatus={actions.handleSetCompetitionStatus}
        />
      )}
    </>
  );
};

const ClubPage = () => {
  const { state, actions } = useSettingsLogic({ syncProfile: false });
  const helloAssoRef = useRef<ViewInstance>(null);
  useRestoreFocusOnClose(state.helloAssoModalVisible, helloAssoRef);
  return (
    <>
      <SettingsClubSection
        theme={state.currentTheme}
        registrationPolicy={state.registrationPolicy}
        handleSetRegistrationPolicy={actions.handleSetRegistrationPolicy}
        helloAssoStatus={state.helloAssoStatus}
        paymentProviderStatus={state.paymentProviderStatus}
        onSelectPaymentProvider={actions.handleSetPaymentProvider}
        onOpenHelloAsso={() => actions.setHelloAssoModalVisible(true)}
        onDisconnectHelloAsso={actions.handleDisconnectHelloAsso}
        helloAssoRef={helloAssoRef}
      />
      <SettingsClubDisciplinesSection theme={state.currentTheme} />
      <HelloAssoModal
        visible={state.helloAssoModalVisible}
        onClose={() => actions.setHelloAssoModalVisible(false)}
        onSuccess={() => {
          actions.loadSettings().catch(() => {});
        }}
      />
    </>
  );
};

/** « Confidentialité et données » (#424, RGPD). */
const PrivacyPage = () => {
  const { state, actions } = useSettingsLogic({ syncProfile: false });
  const isGuest = useAuthStore((s) => s.role) === "GUEST";
  const [exporting, setExporting] = useState(false);
  const [deleteVisible, setDeleteVisible] = useState(false);
  const deleteAccountRef = useRef<ViewInstance>(null);
  useRestoreFocusOnClose(deleteVisible, deleteAccountRef);

  const runExport = useCallback((exportData: () => Promise<void>) => {
    setExporting(true);
    exportData()
      .catch((error: unknown) => {
        Alert.alert(
          "Erreur",
          error instanceof Error && error.message === "SAVE_FAILED"
            ? "Le fichier n'a pas pu être enregistré dans ce dossier. Choisissez-en un autre."
            : "L'export a échoué. Vérifiez votre connexion et réessayez.",
        );
      })
      .finally(() => setExporting(false));
  }, []);

  const handleExportData = useCallback(() => {
    if (Platform.OS !== "android") {
      runExport(exportAndShareMyData);
      return;
    }
    // Android's share sheet offers no way to keep the file on the phone (#926).
    Alert.alert(
      "Exporter mes données",
      "Pour l'enregistrer sur le téléphone, choisissez un dossier, par exemple Documents.",
      [
        { text: "Annuler", style: "cancel" },
        {
          text: "Partager",
          onPress: () => runExport(exportAndShareMyData),
        },
        {
          text: "Enregistrer",
          onPress: () =>
            runExport(async () => {
              if (await saveMyDataOnPhone()) {
                Alert.alert(
                  "Données enregistrées",
                  "Le fichier « ffd-connect-mes-donnees.json » est dans le dossier choisi.",
                );
              }
            }),
        },
      ],
    );
  }, [runExport]);

  const handleDeleteAccountPress = useCallback(() => {
    // Première confirmation légère — la modale exige ensuite le mot de passe.
    Alert.alert(
      "Supprimer mon compte ?",
      "Toutes vos données seront définitivement supprimées. Cette action est irréversible.",
      [
        { text: "Annuler", style: "cancel" },
        {
          text: "Continuer",
          style: "destructive",
          onPress: () => setDeleteVisible(true),
        },
      ],
    );
  }, []);

  return (
    <>
      <SettingsPrivacySection
        theme={state.currentTheme}
        isGuest={isGuest}
        exporting={exporting}
        onExportData={handleExportData}
        onDeleteAccount={handleDeleteAccountPress}
        usageEnabled={state.usageEnabled}
        onToggleUsage={(on) => void actions.handleToggleUsage(on)}
        deleteAccountRef={deleteAccountRef}
      />
      <DeleteAccountModal
        visible={deleteVisible}
        onClose={() => setDeleteVisible(false)}
        onDeleted={() => {
          Alert.alert(
            "Compte supprimé",
            "Vos données ont été supprimées. Au revoir 👋",
          );
          actions.handleAccountDeleted();
        }}
      />
    </>
  );
};

/** A sub-page of the settings, chosen by the route param. */
export const SettingsPageScreen = ({ route, navigation }: Props) => {
  const { theme } = useTheme();
  // Defensive default: no params (bare deep link, navigator test).
  const page = route.params?.page ?? "about";

  return (
    <SettingsPageLayout
      title={SETTINGS_PAGE_TITLES[page]}
      onBack={() => navigation.goBack()}
      testID={`settings-page-${page}`}
    >
      {page === "notifications" && <NotificationsPage />}
      {page === "display" && <DisplayPage />}
      {page === "club" && <ClubPage />}
      {page === "privacy" && <PrivacyPage />}
      {page === "about" && (
        <SettingsAboutPage
          theme={theme}
          onOpenLegal={(doc) => navigation.navigate("Legal", { doc })}
        />
      )}
    </SettingsPageLayout>
  );
};

import { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  AlertTriangle,
  Bell,
  Building2,
  Info,
  Lightbulb,
  LogIn,
  LogOut,
  MessageSquareWarning,
  Palette,
  ShieldCheck,
  UserCog,
} from "lucide-react-native";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  Animated,
  StatusBar,
  StyleSheet,
  TouchableOpacity,
  View,
  type ViewInstance,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { AppText } from "../../../components/AppText";
import {
  GlassHeader,
  GLASS_HEADER_HEIGHT,
} from "../../../components/GlassHeader";
import { ImpersonationModal } from "../components/ImpersonationModal";
import { NotificationBell } from "../../../components/NotificationBell";
import { useClubLogo } from "../../../stores/club.store";
import { useNotificationPreferencesStore } from "../../../stores";
import { RootStackParamList } from "../../../navigation/types";
import * as ImagePicker from "expo-image-picker";
import { ReportModal } from "../../competitions/components/ReportModal";
import { useSettingsLogic } from "../../settings/hooks/useSettingsLogic";
import { ChangePasswordModal } from "../components/ChangePasswordModal";
import { formatLicenseExpiryCountdown } from "../../license/utils/licenseExpiry";
import { styles } from "../components/settings.styles";
import type { UserRole } from "../../auth/services/AuthService";
import { SpaceSelector } from "../components/SpaceSelector";
import { AuthService } from "../../auth/services/AuthService";
import { useAuthStore } from "../../../stores/auth.store";
import { createLogger } from "../../../utils/logger";
import { useRestoreFocusOnClose } from "../../../utils/a11yFocus";
import { SettingsProfileSection } from "../components/SettingsProfileSection";
import { SettingsSecuritySection } from "../components/SettingsSecuritySection";
import { SettingsGroup, SettingsRow } from "../components/SettingsRow";
import { getAppIdentity } from "../../../utils/appIdentity";
import type { ThemePreference } from "../../../context/ThemeContext";
import {
  SETTINGS_PAGE_TITLES,
  type SettingsPageId,
} from "../utils/settingsPages";
import { TrackCorrectionsSettingsSection } from "../../track-corrections/components/TrackCorrectionsSettingsSection";

type SettingsScreenProps = NativeStackScreenProps<
  RootStackParamList,
  "Settings"
>;

const logger = createLogger("SettingsScreen");

const THEME_LABELS: Record<ThemePreference, string> = {
  system: "Thème automatique",
  light: "Thème clair",
  dark: "Thème sombre",
};

export const SettingsScreen = ({ navigation }: SettingsScreenProps) => {
  const insets = useSafeAreaInsets();
  const { state, actions } = useSettingsLogic();
  const { clubLogoUri, setClubLogo } = useClubLogo();
  const roles = useAuthStore((s) => s.roles);
  const refreshAuth = useAuthStore((s) => s.refreshAuth);
  // Admin actions (impersonation, correction review) follow every role.
  const isAdminAccount = useAuthStore((s) => s.hasRole("ADMIN"));
  // Impersonation admin (#545) — remplace l'ancien switch de profil preview.
  const [impersonationVisible, setImpersonationVisible] = useState(false);
  // The store-review account is ADMIN but the API refuses its impersonation.
  const canImpersonate = isAdminAccount && state.isStoreReview === false;

  const {
    currentTheme,
    preference,
    isDark,
    biometricsEnabled,
    biometryType,
    photoUri,
    role,
    changePasswordModalVisible,
    BiometryTypes,
    licenseExpiryDays,
  } = state;

  const {
    setChangePasswordModalVisible,
    loadSettings,
    toggleBiometrics,
    handleLogout,
    handleGuestSignIn,
    handleSelectPhoto,
  } = actions;

  const handleSelectClubLogo = useCallback(async () => {
    try {
      const { status } =
        await ImagePicker.requestMediaLibraryPermissionsAsync();
      // eslint-disable-next-line @typescript-eslint/no-unsafe-enum-comparison
      if (status !== "granted") {
        Alert.alert(
          "Permission requise",
          "Accès à la galerie photo nécessaire pour choisir le logo du club.",
        );
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
        selectionLimit: 1,
      });
      if (
        !result.canceled &&
        result.assets.length > 0 &&
        result.assets[0].uri
      ) {
        await setClubLogo(result.assets[0].uri);
        Alert.alert("Succès", "Logo du club mis à jour.");
      }
    } catch {
      Alert.alert("Erreur", "Impossible de charger l'image.");
    }
  }, [setClubLogo]);

  const handleChangeSpace = useCallback(
    async (space: UserRole) => {
      await AuthService.setActiveSpace(space);
      await refreshAuth();
      await loadSettings();
    },
    [refreshAuth, loadSettings],
  );

  const isGuest = role === "GUEST";

  // --- Préférences de notification (#37) : résumé, réglées dans leur page ---
  const notificationPreferences = useNotificationPreferencesStore(
    (s) => s.preferences,
  );
  const loadNotificationPreferences = useNotificationPreferencesStore(
    (s) => s.load,
  );
  useEffect(() => {
    if (isGuest) return;
    void loadNotificationPreferences();
  }, [isGuest, loadNotificationPreferences]);
  const enabledCount = notificationPreferences.filter((p) => p.enabled).length;
  const notificationSummary =
    notificationPreferences.length > 0
      ? `${enabledCount} sur ${notificationPreferences.length} activées`
      : undefined;

  /** Report form: closed, or open on a problem or an idea. */
  const [reportType, setReportType] = useState<"BUG" | "FEATURE">("BUG");
  const [reportVisible, setReportVisible] = useState(false);
  const openReport = (type: "BUG" | "FEATURE") => {
    setReportType(type);
    setReportVisible(true);
  };
  const openPage = (page: SettingsPageId) =>
    navigation.navigate("SettingsPage", { page });
  const scrollY = useRef(new Animated.Value(0)).current;

  // Screen-reader focus goes back to the row that opened each modal (#22):
  // without it VoiceOver lands on the top of the screen after closing.
  const changePasswordRef = useRef<ViewInstance>(null);
  const reportBugRef = useRef<ViewInstance>(null);
  const reportIdeaRef = useRef<ViewInstance>(null);
  const impersonationRef = useRef<ViewInstance>(null);
  useRestoreFocusOnClose(changePasswordModalVisible, changePasswordRef);
  useRestoreFocusOnClose(
    reportVisible,
    reportType === "BUG" ? reportBugRef : reportIdeaRef,
  );
  useRestoreFocusOnClose(impersonationVisible, impersonationRef);

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: currentTheme.background }]}
      edges={["left", "right"]}
    >
      <StatusBar barStyle={currentTheme.statusBarStyle} />

      <GlassHeader
        theme={currentTheme}
        isDark={isDark}
        title="Réglages"
        scrollY={scrollY}
        right={
          <View style={headerStyles.actions}>
            <SpaceSelector
              roles={roles}
              space={role}
              onChange={(space) => {
                handleChangeSpace(space).catch((error: unknown) => {
                  logger.error("Failed to change space", error);
                  Alert.alert("Erreur", "Impossible de changer d'espace.");
                });
              }}
            />
            {!isGuest && (
              <NotificationBell
                theme={currentTheme}
                isDark={isDark}
                enabled={!isGuest}
                onPress={() => navigation.navigate("Notifications")}
              />
            )}
          </View>
        }
      />

      <Animated.ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + GLASS_HEADER_HEIGHT + 8,
            paddingBottom: insets.bottom + 120,
          },
        ]}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { y: scrollY } } }],
          { useNativeDriver: true },
        )}
      >
        {canImpersonate && (
          <TouchableOpacity
            ref={impersonationRef}
            onPress={() => setImpersonationVisible(true)}
            accessibilityRole="button"
            accessibilityLabel="Se connecter en tant qu'un utilisateur"
            accessibilityHint="Ouvre la recherche d'utilisateur pour l'impersonation"
            testID="settings-impersonation-button"
            style={[
              impersonationStyles.banner,
              { backgroundColor: "#8e44ad18" },
            ]}
          >
            <UserCog size={20} color={isDark ? "#BB8FCE" : "#8e44ad"} />
            <AppText
              variant="body"
              // #8e44ad is 3.4:1 on the dark background.
              color={isDark ? "#BB8FCE" : "#8e44ad"}
              style={impersonationStyles.text}
            >
              Se connecter en tant que (impersonation)
            </AppText>
          </TouchableOpacity>
        )}

        {licenseExpiryDays !== null && (
          <View
            accessible
            accessibilityRole="alert"
            style={[
              licenseExpiryStyles.banner,
              { backgroundColor: `${currentTheme.warning}20` },
            ]}
          >
            <AlertTriangle size={20} color={currentTheme.warningText} />
            <AppText
              variant="body"
              color={currentTheme.warningText}
              style={licenseExpiryStyles.text}
            >
              {formatLicenseExpiryCountdown(licenseExpiryDays)}. Contactez votre
              club pour le renouvellement.
            </AppText>
          </View>
        )}

        <SettingsProfileSection
          theme={currentTheme}
          role={role}
          photoUri={photoUri}
          clubLogoUri={clubLogoUri}
          onSelectPhoto={() => {
            handleSelectPhoto().catch(() => {});
          }}
          onSelectClubLogo={() => {
            handleSelectClubLogo().catch(() => {});
          }}
        />

        {isGuest && (
          <SettingsGroup theme={currentTheme}>
            <SettingsRow
              theme={currentTheme}
              icon={LogIn}
              label="Se connecter ou créer un compte"
              first
              onPress={handleGuestSignIn}
              accessibilityHint="Quitte le mode invité pour se connecter"
              testID="settings-login-button"
            />
          </SettingsGroup>
        )}

        <SettingsGroup
          theme={currentTheme}
          title={isGuest ? undefined : "Compte"}
        >
          {!isGuest && (
            <SettingsSecuritySection
              theme={currentTheme}
              biometryType={biometryType}
              biometricsEnabled={biometricsEnabled}
              toggleBiometrics={(on) => {
                void toggleBiometrics(on);
              }}
              isFaceId={biometryType === BiometryTypes.FaceID}
              onChangePassword={() => {
                setChangePasswordModalVisible(true);
              }}
              changePasswordRef={changePasswordRef}
            />
          )}
          {role === "CLUB" && (
            <SettingsRow
              theme={currentTheme}
              icon={Building2}
              label={SETTINGS_PAGE_TITLES.club}
              detail="Inscriptions, paiement en ligne, disciplines"
              onPress={() => openPage("club")}
              accessibilityHint="Ouvre les réglages de votre club"
              testID="settings-open-club"
            />
          )}
          <SettingsRow
            theme={currentTheme}
            icon={ShieldCheck}
            label={SETTINGS_PAGE_TITLES.privacy}
            first={isGuest}
            onPress={() => openPage("privacy")}
            accessibilityHint={
              isGuest
                ? "Ouvre le réglage de la mesure d'audience"
                : "Ouvre l'export de vos données et la suppression du compte"
            }
            testID="settings-open-privacy"
          />
        </SettingsGroup>

        <SettingsGroup theme={currentTheme} title="Préférences">
          {/* Les préférences supposent un compte : rien à régler pour un invité. */}
          {!isGuest && (
            <SettingsRow
              theme={currentTheme}
              icon={Bell}
              label={SETTINGS_PAGE_TITLES.notifications}
              detail={notificationSummary}
              first
              onPress={() => openPage("notifications")}
              accessibilityHint="Choisissez les alertes reçues sur ce téléphone"
              testID="settings-open-notifications"
            />
          )}
          <SettingsRow
            theme={currentTheme}
            icon={Palette}
            label={SETTINGS_PAGE_TITLES.display}
            detail={THEME_LABELS[preference]}
            first={isGuest}
            onPress={() => openPage("display")}
            accessibilityHint="Ouvre le thème, les animations et l'affichage à l'ouverture"
            testID="settings-open-display"
          />
          {/* Propositions de correction des musiques : suivi pour tout compte,
              file de validation pour l'admin. */}
          {!isGuest && (
            <TrackCorrectionsSettingsSection
              theme={currentTheme}
              isAdmin={isAdminAccount}
              onOpenMine={() => navigation.navigate("MyTrackCorrections")}
              onOpenReview={() => navigation.navigate("TrackCorrectionsReview")}
            />
          )}
        </SettingsGroup>

        <SettingsGroup theme={currentTheme} title="Aide">
          <SettingsRow
            theme={currentTheme}
            icon={MessageSquareWarning}
            label="Signaler un problème"
            first
            onPress={() => openReport("BUG")}
            accessibilityHint="Ouvre le formulaire de signalement"
            testID="settings-report-bug-button"
            rowRef={reportBugRef}
          />
          <SettingsRow
            theme={currentTheme}
            icon={Lightbulb}
            label="Proposer une idée"
            onPress={() => openReport("FEATURE")}
            accessibilityHint="Ouvre le formulaire de suggestion"
            testID="settings-report-idea-button"
            rowRef={reportIdeaRef}
          />
          <SettingsRow
            theme={currentTheme}
            icon={Info}
            label={SETTINGS_PAGE_TITLES.about}
            detail={`Version ${getAppIdentity().running}`}
            onPress={() => openPage("about")}
            accessibilityHint="Affiche la version, l'état du serveur et les textes légaux"
            testID="settings-tech-info-button"
          />
        </SettingsGroup>

        {!isGuest && (
          <SettingsGroup theme={currentTheme}>
            <SettingsRow
              theme={currentTheme}
              icon={LogOut}
              label="Se déconnecter"
              first
              action
              danger
              onPress={handleLogout}
              accessibilityHint="Demande une confirmation"
              testID="settings-logout-button"
            />
          </SettingsGroup>
        )}

        <ReportModal
          visible={reportVisible}
          initialType={reportType}
          onClose={() => setReportVisible(false)}
        />

        <ChangePasswordModal
          visible={changePasswordModalVisible}
          onClose={() => setChangePasswordModalVisible(false)}
        />
      </Animated.ScrollView>

      {/* Rendered OUTSIDE the ScrollView on purpose: touches inside a <Modal>
          still bubble through its React ancestors, so a parent ScrollView with
          the default keyboardShouldPersistTaps="never" captured the first tap
          (keyboard dismiss only) — every tap in the search sheet needed two. */}
      {canImpersonate && (
        <ImpersonationModal
          visible={impersonationVisible}
          onClose={() => setImpersonationVisible(false)}
        />
      )}
    </SafeAreaView>
  );
};

const licenseExpiryStyles = StyleSheet.create({
  banner: {
    flexDirection: "row",
    alignItems: "center",
    padding: 14,
    borderRadius: 12,
    marginBottom: 20,
  },
  text: {
    flex: 1,
    marginLeft: 10,
    fontSize: 14,
  },
});

const headerStyles = StyleSheet.create({
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
});

const impersonationStyles = StyleSheet.create({
  banner: {
    flexDirection: "row",
    alignItems: "center",
    padding: 14,
    borderRadius: 12,
    marginBottom: 16,
  },
  text: {
    flex: 1,
    marginLeft: 10,
    fontSize: 14,
    fontWeight: "600",
  },
});

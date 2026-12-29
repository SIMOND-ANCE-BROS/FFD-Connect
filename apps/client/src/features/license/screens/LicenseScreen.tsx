import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { AlertCircle, Share, User, WifiOff } from "lucide-react-native";
import React, { useCallback, useRef, useState } from "react";
import {
  Animated,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  TouchableOpacity,
  UIManager,
  View,
  type ViewInstance,
} from "react-native";
import { AppModal } from "../../../components/AppModal";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { EntryQrCode } from "../components/EntryQrCode";

import { AppText } from "../../../components/AppText";
import { BetaNotice } from "../../../components/BetaNotice";
import { BETA_NOTICES } from "../../../constants/betaNotices";
import {
  GlassHeader,
  GLASS_HEADER_HEIGHT,
} from "../../../components/GlassHeader";
import { NotificationBell } from "../../../components/NotificationBell";
import { getStackLayout, StackedCard } from "../../../components/StackedCard";
import { AddLicenseCard } from "../components/AddLicenseCard";
import { AddToAppleWalletButton } from "../components/AddToAppleWalletButton";
import { AddToGoogleWalletButton } from "../components/AddToGoogleWalletButton";
import { BigBarcode } from "../components/BigBarcode";
import {
  LicenseCard,
  LicenseType,
  LicenseUser,
} from "../components/LicenseCard";
import { LicenseClaimBanner } from "../components/LicenseClaimBanner";
import { LicenseRenewalBanner } from "../components/LicenseRenewalBanner";
import { ParentalConsentBanner } from "../../parental-consent/ParentalConsentBanner";
import { computeLicenseExpiry } from "../utils/licenseExpiry";
import { getFfdSeason } from "../utils/licenseSeason";
import { SwipeableLicenseCard } from "../components/SwipeableLicenseCard";
import { WdsfEntryModal } from "../components/WdsfEntryModal";

import { useTheme } from "../../../context/ThemeContext";
import { useMotionEnabled } from "../../../hooks/useReducedMotion";
import { useAuthStore } from "../../../stores/auth.store";
import type { RootStackParamList } from "../../../navigation/types";
import { isWdsfQrData } from "../../../utils/typeGuards";
import { useEntryQrBatch } from "../hooks/useEntryQrBatch";
import { useLicenseLogic } from "../hooks/useLicenseLogic";
import { useRestoreFocusOnClose } from "../../../utils/a11yFocus";
import { buildLicenseQrData } from "../utils/licenseQrData";

if (Platform.OS === "android") {
  if (UIManager.setLayoutAnimationEnabledExperimental) {
    UIManager.setLayoutAnimationEnabledExperimental(true);
  }
}

/**
 * Bottom clearance for the floating tab bar (70pt pill + its own bottom gap)
 * and the mini player that can sit above it — same budget as the other tab
 * root screens. Without it the end of the content hides behind the tab bar.
 */
const FLOATING_TAB_BAR_CLEARANCE = 120;

type LicenseListItem = { type: string; data: LicenseUser | null };

/** Screen reader label of a card behind the front one (brings it forward). */
const stackedCardLabel = (type: string): string => {
  switch (type) {
    case "FFD":
      return "Licence FFD";
    case "WDSF":
      return "Licence WDSF";
    case "ADD_WDSF":
      return "Ajouter la licence WDSF";
    case "STAFF":
      return "Carte du compte";
    default:
      return "Licence";
  }
};

export const LicenseScreen: React.FC = () => {
  const { state, actions } = useLicenseLogic();
  const { theme: currentTheme, isDark } = useTheme();
  const motionEnabled = useMotionEnabled();
  const insets = useSafeAreaInsets();
  const scrollY = useRef(new Animated.Value(0)).current;
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [addWdsfOrigin, setAddWdsfOrigin] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  // Focus back on « Ajouter la licence WDSF » when its modal closes (#22).
  const addWdsfCardRef = useRef<ViewInstance>(null);
  useRestoreFocusOnClose(state.wdsfModalVisible, addWdsfCardRef);

  // Support access (#759): the server withholds the licence QR and the
  // Wallet pass, so the screen shows neither.
  const impersonating = useAuthStore((s) => s.impersonating);
  const ffdUser =
    state.listItems.find((item) => item.type === "FFD")?.data ?? null;
  // Rotating entry QR (#24): fetched while online, served offline at the venue.
  const entryQrBatch = useEntryQrBatch(ffdUser !== null);
  const activeQrId =
    state.activeQrData !== null && typeof state.activeQrData === "object"
      ? state.activeQrData.id
      : undefined;
  // Only the FFD licence QR rotates: never the WDSF card, nor another number.
  const modalEntryQrBatch =
    entryQrBatch && activeQrId === entryQrBatch.number ? entryQrBatch : null;
  const ffdValidUntilRaw = ffdUser?.validUntilRaw ?? null;
  const offlineExpired =
    !!ffdValidUntilRaw &&
    computeLicenseExpiry(ffdValidUntilRaw).status === "expired";
  // Offline validity dot: neutral without an expiry date (#211) — an unknown
  // validity is neither "valid" (green) nor "expired" (red).
  const offlineDotColor = !ffdValidUntilRaw
    ? currentTheme.textSecondary
    : offlineExpired
      ? currentTheme.dangerText
      : currentTheme.successText;

  // Measured height of each wallet card (by list index): sizes the stack,
  // whose cards are absolutely positioned.
  const [cardHeights, setCardHeights] = useState<Record<number, number>>({});
  const handleCardHeight = useCallback((index: number, height: number) => {
    setCardHeights((previous) =>
      previous[index] === height ? previous : { ...previous, [index]: height },
    );
  }, []);
  const stack = getStackLayout(
    state.listItems.length,
    state.activeCardIndex,
    state.listItems.map((_, index) => cardHeights[index]),
  );
  const stackProps = (index: number) => ({
    index,
    isActive: index === state.activeCardIndex,
    offset: stack.offsets[index] ?? 0,
    clipHeight: stack.clipHeights[index],
    onHeightChange: handleCardHeight,
    pullY: state.pullY,
    pullGesture: state.pullGesture,
    backCardLabel: stackedCardLabel(state.listItems[index]?.type ?? ""),
    animated: motionEnabled,
  });

  // FFD/WDSF card (WDSF wrapped for swipe-to-remove) in the stacked wallet.
  // Every card is rendered in full, even behind the front one.
  const renderLicenseCard = (item: LicenseListItem, isActive: boolean) => {
    const user = item.data as LicenseUser;
    if (item.type === "WDSF") {
      return (
        <SwipeableLicenseCard
          onRemove={actions.handleRemoveWdsfWithConfirm}
          enabled={isActive}
          theme={currentTheme}
        >
          <LicenseCard
            type="WDSF"
            user={user}
            photoUri={state.photoUri}
            onShowQr={
              // Same rule as the FFD card: no QR during a support access.
              impersonating
                ? undefined
                : () =>
                    actions.handleShowQr(
                      JSON.stringify({
                        id: item.data?.licenseNumber,
                        valid: true,
                        type: item.type,
                      }),
                    )
            }
            themeOverride={isDark ? "dark" : "light"}
            onOptions={actions.handleRemoveWdsfWithConfirm}
            testID="license-card-WDSF"
          />
        </SwipeableLicenseCard>
      );
    }
    return (
      <LicenseCard
        type={item.type as LicenseType}
        user={user}
        photoUri={state.photoUri}
        onShowQr={
          // No entry QR at all during a support access (#759): the card
          // shows no QR rather than an unsigned fallback.
          impersonating
            ? undefined
            : () =>
                actions.handleShowQr(
                  // QR signé par le serveur (#168) tel quel, sinon
                  // ancien contenu (backend ancien / snapshot antérieur).
                  buildLicenseQrData(user, item.type),
                )
        }
        themeOverride={isDark ? "dark" : "light"}
        testID={`license-card-${item.type}`}
      />
    );
  };

  const activeItemType = state.listItems[state.activeCardIndex]?.type;
  const isGuest = state.listItems.some((item) => item.type === "GUEST");

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: currentTheme.background }]}
      edges={["left", "right"]}
    >
      <StatusBar barStyle={currentTheme.statusBarStyle} />

      <GlassHeader
        theme={currentTheme}
        isDark={isDark}
        title="Mes licences"
        scrollY={scrollY}
        right={
          <View style={styles.headerActions}>
            {/* Le renouvellement se fait via la bannière d'expiration (cliquable)
                affichée quand la licence approche/à échéance. Plus de bouton
                dédié dans l'en-tête (redondant). */}
            {/* Only a real FFD licence can be shared: never for a STAFF/CLUB
                account card without one. */}
            {ffdUser ? (
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Partager la licence en PDF"
                accessibilityHint="Génère un PDF de votre licence à partager"
                accessibilityState={{
                  disabled: state.loadingPdf,
                  busy: state.loadingPdf,
                }}
                testID="license-screen-share-button"
                onPress={() => {
                  actions.generateAndSharePdf().catch(() => {});
                }}
                disabled={state.loadingPdf}
                style={[
                  styles.shareIcon,
                  isDark ? styles.iconBoxDark : styles.iconBoxLight,
                  { borderColor: currentTheme.border },
                ]}
              >
                <Share size={22} color={currentTheme.text} />
              </TouchableOpacity>
            ) : null}
            <NotificationBell
              theme={currentTheme}
              isDark={isDark}
              onPress={() => navigation.getParent()?.navigate("Notifications")}
            />
          </View>
        }
      />

      <Animated.ScrollView
        contentContainerStyle={[
          {
            paddingTop: insets.top + GLASS_HEADER_HEIGHT + 8,
            paddingBottom: insets.bottom + FLOATING_TAB_BAR_CLEARANCE,
          },
        ]}
        style={styles.mainContainer}
        testID="license-screen-scroll-view"
        scrollEventThrottle={16}
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { y: scrollY } } }],
          { useNativeDriver: true },
        )}
      >
        <AppText
          variant="caption"
          color={currentTheme.textSecondary}
          style={styles.seasonSubtitle}
        >
          Saison {getFfdSeason(new Date(), "-")}
        </AppText>
        {/* Mode hors-ligne (#416) : licence servie depuis le snapshot local,
            validité recalculée localement (vert/rouge). */}
        {state.offlineSince ? (
          <View
            style={[
              offlineStyles.banner,
              { backgroundColor: `${currentTheme.textSecondary}18` },
            ]}
            testID="license-offline-banner"
            // Dot colour is decorative: the text carries the information.
            accessible
          >
            <View
              testID="license-offline-dot"
              style={[offlineStyles.dot, { backgroundColor: offlineDotColor }]}
            />
            <AppText variant="caption" color={currentTheme.textSecondary}>
              {ffdUser
                ? "Hors ligne — licence enregistrée le "
                : "Hors ligne — carte enregistrée le "}
              {new Date(state.offlineSince).toLocaleDateString("fr-FR")}
              {ffdValidUntilRaw
                ? offlineExpired
                  ? " — licence expirée"
                  : " — licence valide"
                : ""}
            </AppText>
          </View>
        ) : null}
        {/* License could not be loaded and no local snapshot of this account
            exists: say so explicitly instead of an empty wallet. Licensees
            only — STAFF/CLUB keep their account card. */}
        {state.licenseUnavailable && !ffdUser && state.role === "LICENSEE" ? (
          <View
            style={[
              offlineStyles.unavailable,
              {
                backgroundColor: currentTheme.surface,
                borderColor: currentTheme.border,
              },
            ]}
            testID="license-unavailable"
            accessible
            accessibilityRole="alert"
          >
            {state.licenseUnavailableReason === "offline" ? (
              <WifiOff size={36} color={currentTheme.textSecondary} />
            ) : (
              <AlertCircle size={36} color={currentTheme.textSecondary} />
            )}
            <AppText
              variant="h3"
              align="center"
              color={currentTheme.text}
              style={offlineStyles.unavailableTitle}
            >
              Licence indisponible
            </AppText>
            <AppText
              variant="body"
              align="center"
              color={currentTheme.textSecondary}
            >
              {state.licenseUnavailableReason === "offline"
                ? "Impossible de charger votre licence et aucune copie n'est enregistrée sur cet appareil. Connectez-vous à internet puis rouvrez cet écran : elle restera ensuite consultable hors ligne."
                : "Impossible de charger votre licence pour le moment. Réessayez plus tard."}
            </AppText>
          </View>
        ) : null}
        <ParentalConsentBanner
          onPress={() => navigation.getParent()?.navigate("ParentalConsent")}
        />
        {state.awaitsLicence ? (
          <LicenseClaimBanner
            onPress={() => navigation.getParent()?.navigate("LicenseClaim")}
          />
        ) : (
          <LicenseRenewalBanner
            validUntil={ffdValidUntilRaw}
            onPress={() => navigation.getParent()?.navigate("LicenseRenewal")}
          />
        )}
        {/* Beta: the displayed license (and its Wallet pass) is not yet
            accepted at competitions — shown above the cards and the
            Apple Wallet button. */}
        {isGuest || state.awaitsLicence ? null : (
          <BetaNotice
            title={BETA_NOTICES.license.title}
            message={BETA_NOTICES.license.message}
            style={styles.betaNotice}
            testID="license-beta-notice"
          />
        )}
        <View
          style={[styles.walletContainer, { height: stack.height }]}
          testID="license-screen-wallet"
        >
          {state.listItems.map((item, index) => {
            const isActive = index === state.activeCardIndex;

            if (item.type === "ADD_WDSF") {
              return (
                <StackedCard
                  key="add-wdsf"
                  ref={addWdsfCardRef}
                  {...stackProps(index)}
                  isPullable={false}
                  onPress={actions.handleAddWdsf}
                  testID="license-screen-add-wdsf-card"
                >
                  <AddLicenseCard
                    pullY={state.pullY}
                    theme={currentTheme}
                    onPlusLayout={setAddWdsfOrigin}
                  />
                </StackedCard>
              );
            }

            if (item.type === "GUEST") {
              return (
                <StackedCard
                  key="guest"
                  {...stackProps(index)}
                  isPullable={false}
                  onPress={() => {}}
                  testID="license-screen-guest-card"
                >
                  <View
                    style={[
                      styles.guestCard,
                      {
                        backgroundColor: currentTheme.surface,
                        borderColor: currentTheme.border,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.guestIconBox,
                        isDark
                          ? styles.guestIconBoxDark
                          : styles.guestIconBoxLight,
                      ]}
                    >
                      <User size={32} color={currentTheme.textSecondary} />
                    </View>
                    <AppText
                      variant="h2"
                      align="center"
                      style={[styles.guestTitle]}
                    >
                      Mode Invité
                    </AppText>
                    <AppText variant="body" align="center">
                      Vous consultez l'application en tant qu'invité.
                      Connectez-vous avec votre licence pour accéder à toutes
                      les fonctionnalités.
                    </AppText>
                  </View>
                </StackedCard>
              );
            }

            if (item.type === "STAFF") {
              return (
                <StackedCard
                  key="staff"
                  {...stackProps(index)}
                  isPullable={false}
                  onPress={() => actions.handleCardPress(index)}
                  testID="license-screen-staff-card"
                >
                  <LicenseCard
                    type="FFD"
                    variant="account"
                    user={item.data as LicenseUser}
                    photoUri={state.photoUri}
                    // No QR: a STAFF/CLUB account holds no license to scan,
                    // and an unsigned « valid » QR would be invented (#234).
                    themeOverride={isDark ? "dark" : "light"}
                    testID={`license-card-${index}`}
                  />
                </StackedCard>
              );
            }

            const isPullable =
              item.type === "FFD" && !state.showWdsf && isActive;

            return (
              <StackedCard
                key={index}
                {...stackProps(index)}
                isPullable={isPullable}
                onPress={() => actions.handleCardPress(index)}
                testID={`license-screen-card-${item.type}`}
              >
                {renderLicenseCard(item, isActive)}
              </StackedCard>
            );
          })}
        </View>
        {/* Apple Wallet (#163) on iOS, Google Wallet (#166) on Android: FFD
            license only — hidden while the WDSF card is the active one. */}
        {ffdUser && activeItemType !== "WDSF" && !impersonating ? (
          <>
            <AddToAppleWalletButton
              license={ffdUser}
              servedFromSnapshot={Boolean(state.offlineSince)}
            />
            <AddToGoogleWalletButton
              license={ffdUser}
              servedFromSnapshot={Boolean(state.offlineSince)}
            />
          </>
        ) : null}
      </Animated.ScrollView>

      <WdsfEntryModal
        visible={state.wdsfModalVisible}
        onClose={() => actions.setWdsfModalVisible(false)}
        onVerify={(min: string) => {
          actions.handleVerifyWdsf(min).catch(() => {});
        }}
        loading={state.verifyingWdsf}
        error={state.wdsfError}
        theme={currentTheme}
        testID="wdsf-entry-modal"
        origin={addWdsfOrigin}
      />

      <AppModal
        visible={state.showQr}
        transparent={true}
        animationType="fade"
        onRequestClose={() => actions.setShowQr(false)}
        testID="qr-code-modal"
      >
        {/* Fond et carte sont frères (cf. SpaceSheet) : un bouton englobant
            la carte serait lu par VoiceOver comme un seul élément. */}
        <View style={styles.modalOverlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => actions.setShowQr(false)}
            testID="qr-modal-overlay"
            accessibilityRole="button"
            accessibilityLabel="Fermer"
            accessibilityHint="Ferme le code de la licence"
          />
          <View
            testID="qr-modal-card"
            // Keep VoiceOver inside the card while the code is displayed.
            accessibilityViewIsModal
            style={[
              styles.qrModalContent,
              { backgroundColor: currentTheme.surface },
            ]}
          >
            {isWdsfQrData(state.activeQrData) ? (
              <BigBarcode value={state.activeQrData.id ?? ""} />
            ) : (
              <View style={styles.qrCodeContainer}>
                <EntryQrCode
                  batch={modalEntryQrBatch}
                  fallbackValue={JSON.stringify(state.activeQrData)}
                  size={220}
                  spokenLabel="QR code de votre licence"
                />
              </View>
            )}
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Fermer"
              accessibilityHint="Ferme le code de la licence"
              onPress={() => actions.setShowQr(false)}
              style={styles.modalCloseButton}
              testID="qr-modal-close-button"
            >
              <AppText variant="button">Fermer</AppText>
            </TouchableOpacity>
          </View>
        </View>
      </AppModal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  seasonSubtitle: {
    paddingHorizontal: 20,
    marginBottom: 10,
  },
  betaNotice: {
    marginHorizontal: 20,
    marginBottom: 12,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  walletContainer: {
    marginTop: 10,
    marginBottom: 10,
    // Margins, not padding: the stacked cards are absolutely positioned and
    // would ignore a padding. The height comes from the stack layout, so the
    // Apple Wallet button sits right under the front card.
    marginHorizontal: 20,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.2)",
    justifyContent: "center",
    alignItems: "center",
  },
  qrModalContent: {
    padding: 30,
    borderRadius: 24,
    alignItems: "center",
    width: "90%",
  },
  mainContainer: {
    flex: 1,
  },
  qrCodeContainer: {
    padding: 20,
    backgroundColor: "white",
    borderRadius: 20,
    marginBottom: 20,
  },
  modalCloseButton: {
    padding: 10,
    minHeight: 44,
    justifyContent: "center",
  },
  guestCard: {
    padding: 24,
    borderRadius: 24,
    alignItems: "center",
    borderWidth: 1,
    minHeight: 280,
    justifyContent: "center",
  },
  guestIconBox: {
    width: 64,
    height: 64,
    borderRadius: 32,
    marginBottom: 16,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
  },
  guestTitle: {
    marginBottom: 8,
  },
  shareIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
  },
  iconBoxLight: {
    backgroundColor: "#F5F5F5",
  },
  iconBoxDark: {
    backgroundColor: "rgba(255,255,255,0.05)",
  },
  guestIconBoxLight: {
    backgroundColor: "#F0F0F0",
  },
  guestIconBoxDark: {
    backgroundColor: "rgba(255,255,255,0.1)",
  },
});

const offlineStyles = StyleSheet.create({
  banner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 10,
    marginBottom: 10,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  unavailable: {
    alignItems: "center",
    gap: 8,
    marginHorizontal: 20,
    marginBottom: 16,
    padding: 24,
    borderRadius: 16,
    borderWidth: 1,
  },
  unavailableTitle: { marginTop: 4 },
});

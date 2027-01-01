import {
  CommonActions,
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
  NavigationContainerRef,
} from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import React, { useRef, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { useTheme } from "../context/ThemeContext";
import { ensureRestoreKey } from "../features/auth/services/restoreKey";
import { restoreSessionAtLaunch } from "../features/auth/services/sessionRestoration";
import { useAuthRepository } from "../features/auth/context/AuthContext";
import { useAuthStore } from "../stores/auth.store";
import { useAuthReturnStore } from "../stores/authReturn.store";
import { analytics } from "../services/analytics";
import { logger } from "../utils/logger";

// --- Auth screens ---
import { ForgotPasswordScreen } from "../features/auth/screens/ForgotPasswordScreen";
import { LoginScreen } from "../features/auth/screens/LoginScreen";
import { RegisterScreen } from "../features/auth/screens/RegisterScreen";
import { ResetPasswordScreen } from "../features/auth/screens/ResetPasswordScreen";

// --- Club screens ---
import { ClubCompetitionFormScreen } from "../features/club/screens/ClubCompetitionFormScreen";
import { ClubCompetitionsScreen } from "../features/club/screens/ClubCompetitionsScreen";
import { ClubCouplesScreen } from "../features/club/screens/ClubCouplesScreen";
import { ClubDashboardScreen } from "../features/club/screens/ClubDashboardScreen";
import { ClubMemberEditorScreen } from "../features/club/screens/ClubMemberEditorScreen";
import { ClubMembersScreen } from "../features/club/screens/ClubMembersScreen";
import { ClubAnnouncementsScreen } from "../features/club/screens/ClubAnnouncementsScreen";
import { ClubMembershipsScreen } from "../features/club/screens/ClubMembershipsScreen";
import { ClubRefundsDueScreen } from "../features/club/screens/ClubRefundsDueScreen";
import { ClubResultsImportScreen } from "../features/club/screens/ClubResultsImportScreen";
import { ClubRegistrationsScreen } from "../features/club/screens/ClubRegistrationsScreen";
import { ClubSoloTeamDetailScreen } from "../features/club/screens/ClubSoloTeamDetailScreen";
import { ClubSoloTeamsScreen } from "../features/club/screens/ClubSoloTeamsScreen";

// --- Competition screens ---
import { CompetitionDetailScreen } from "../features/competitions/screens/CompetitionDetailScreen";
import { EventRegistrantsScreen } from "../features/competitions/screens/EventRegistrantsScreen";
import { SeatPickerScreen } from "../features/competitions/screens/SeatPickerScreen";
import { LiveResultsScreen } from "../features/competitions/screens/LiveResultsScreen";
import { WdsfEventScreen } from "../features/competitions/screens/WdsfEventScreen";
import { WdsfResultsScreen } from "../features/competitions/screens/WdsfResultsScreen";
import { VolunteerCheckinScreen } from "../features/competitions/screens/VolunteerCheckinScreen";

// --- License screens ---
import { PartnerSearchScreen } from "../features/partner-search/screens/PartnerSearchScreen";
import { MyPartnerProfileScreen } from "../features/partner-search/screens/MyPartnerProfileScreen";
import { PartnerProfileScreen } from "../features/partner-search/screens/PartnerProfileScreen";
import { PartnerMatchScreen } from "../features/partner-search/screens/PartnerMatchScreen";
import { PartnerMatchesScreen } from "../features/partner-search/screens/PartnerMatchesScreen";
import { PartnerConversationScreen } from "../features/partner-search/screens/PartnerConversationScreen";
import { LicenseClaimScreen } from "../features/license/screens/LicenseClaimScreen";
import { LicenseRenewalScreen } from "../features/license/screens/LicenseRenewalScreen";
import { ParentalConsentScreen } from "../features/parental-consent/ParentalConsentScreen";
import { ScannerScreen } from "../features/license/screens/ScannerScreen";

// --- Player & Performance screens ---
import { AudioPlayerScreen } from "../features/player/screens/AudioPlayerScreen";
import { PerformancePlayerScreen } from "../features/performance/screens/PerformancePlayerScreen";
import { PerformanceSetupScreen } from "../features/performance/screens/PerformanceSetupScreen";

// --- Other screens ---
import { ViewCareerScreen } from "../features/career/screens/ViewCareerScreen";
import { RegulationsScreen } from "../features/regulations/screens/RegulationsScreen";
import { TopBannersLayout } from "../components/TopBannersLayout";
import { ModalScreenSides } from "../components/WindowSides";
import { CguAcceptanceModal } from "../features/legal/CguAcceptanceModal";
import { PrivacyPolicyNotice } from "../features/legal/PrivacyPolicyNotice";
import { SettingsPageScreen } from "../features/settings/screens/SettingsPageScreen";
import { LegalScreen } from "../features/legal/LegalScreen";

// --- Profile screen ---
import { NotificationsScreen } from "../features/settings/screens/NotificationsScreen";
import { resolveCareerTarget } from "../features/settings/services/openCareerTarget";
import { queryClient } from "../services/queryClient";
import { MyTrackCorrectionsScreen } from "../features/track-corrections/screens/MyTrackCorrectionsScreen";
import { TrackCorrectionsReviewScreen } from "../features/track-corrections/screens/TrackCorrectionsReviewScreen";

// --- Components ---
import { MiniPlayer } from "../features/player/components/MiniPlayer";
import { nextAuthReturnStep } from "./authReturn";
import { linking } from "./linking";
import { MainTabs } from "./MainTabs";
import { statusBarOptions } from "./statusBarOptions";
import { RootStackParamList } from "./types";

const Stack = createNativeStackNavigator<RootStackParamList>();

const modalLayout = ({ children }: { children: React.ReactElement }) => (
  <ModalScreenSides>{children}</ModalScreenSides>
);

export const AppNavigator = () => {
  const { theme: currentTheme, isDark } = useTheme();
  const {
    isLoggedIn,
    isGuest,
    refreshAuth,
    pendingDeepLink,
    setPendingDeepLink,
    impersonating,
    role,
  } = useAuthStore();
  const auth = useAuthRepository();
  const authReturnTarget = useAuthReturnStore((s) => s.target);
  const clearAuthReturn = useAuthReturnStore((s) => s.clear);
  const [currentRouteName, setCurrentRouteName] = useState<string | undefined>(
    "Login",
  );
  const navigationRef =
    useRef<NavigationContainerRef<RootStackParamList>>(null);
  // The container resolves the launch URL first (`linking`): until it is
  // ready it has no state, and nothing can be opened in it.
  const [navigationReady, setNavigationReady] = useState(false);

  // Initialize auth state from AsyncStorage on mount
  React.useEffect(() => {
    // A new Android phone may sign itself in first (#1557). Never rejects.
    void restoreSessionAtLaunch().then(refreshAuth);
  }, [refreshAuth]);

  // Whatever opened the session: login, launch, biometric unlock, end of a
  // support access. Never for a support access itself nor a guest.
  React.useEffect(() => {
    if (isLoggedIn && !isGuest && !impersonating) void ensureRestoreKey();
  }, [isLoggedIn, isGuest, impersonating]);

  // Navigate to pending deep link once authenticated. A notification tapped
  // while the app was closed is known before the container is ready: the
  // effect runs again when it is.
  React.useEffect(() => {
    if (isLoggedIn && pendingDeepLink && navigationRef.current) {
      // Not getState(): it stays undefined until a first navigation.
      if (navigationRef.current.isReady()) {
        // Avec ses paramètres : sans eux, « ouvrir la compétition » se réduisait
        // à « ouvrir un écran », ce qui ne veut rien dire pour CompetitionDetail.
        //
        // `dispatch(CommonActions.navigate(...))` plutôt que `navigate(a, b)` :
        // l'écran est une union de clés, et le typage de React Navigation ne
        // sait pas corréler la clé avec ses paramètres dans ce cas. L'action
        // explicite évite un double `as never` qui ne compile pas.
        const link = resolveCareerTarget(pendingDeepLink, role, queryClient);
        navigationRef.current.dispatch(
          CommonActions.navigate({
            name: link.screen,
            params: link.params,
            // A tab (e.g. Career, #875) opens in the existing tabs instead of
            // pushing a second copy of them.
            pop: link.screen === "Main",
          }),
        );
        setPendingDeepLink(null);
      }
    }
  }, [isLoggedIn, pendingDeepLink, setPendingDeepLink, role, navigationReady]);

  // Guest who left for Login from a protected action (#20): once signed in,
  // reopen the screen they started from instead of leaving them on the home
  // tab. Same dispatch as the deep link above.
  React.useEffect(() => {
    const step = nextAuthReturnStep(isLoggedIn, isGuest, authReturnTarget);
    if (step === "drop") {
      clearAuthReturn();
      return;
    }
    if (step !== "navigate" || !authReturnTarget) return;
    const nav = navigationRef.current;
    if (!nav?.isReady()) return;
    nav.dispatch(
      CommonActions.navigate({
        name: authReturnTarget.screen,
        params: authReturnTarget.params,
      }),
    );
    clearAuthReturn();
  }, [isLoggedIn, isGuest, authReturnTarget, clearAuthReturn]);

  // Show loading while auth state is being determined from AsyncStorage
  if (isLoggedIn === null) {
    return (
      <View
        style={{
          flex: 1,
          justifyContent: "center",
          alignItems: "center",
          backgroundColor: currentTheme.background,
        }}
      >
        <ActivityIndicator size="large" color={currentTheme.primary} />
      </View>
    );
  }

  const NavigationTheme = {
    ...(isDark ? DarkTheme : DefaultTheme),
    colors: {
      ...(isDark ? DarkTheme.colors : DefaultTheme.colors),
      background: currentTheme.background,
      card: currentTheme.surface,
      text: currentTheme.text,
      border: currentTheme.border,
      primary: currentTheme.primary,
    },
  };

  return (
    // Impersonation (#545) and offline (#416) banners sit ABOVE the navigator
    // in the layout flow and push it down instead of overlaying headers.
    <TopBannersLayout>
      <NavigationContainer
        theme={NavigationTheme}
        ref={navigationRef}
        linking={linking}
        onReady={() => {
          setNavigationReady(true);
          const routeName = navigationRef.current?.getCurrentRoute()?.name;
          setCurrentRouteName(routeName ?? undefined);
          if (routeName) {
            analytics.logScreenView(routeName);
          }
          try {
            logger.info(`Navigation State Change: ${currentRouteName}`);
          } catch {
            // Ignore logger errors during initialization
          }
        }}
        onStateChange={() => {
          const routeName = navigationRef.current?.getCurrentRoute()?.name;
          const previousRouteName = currentRouteName;

          if (previousRouteName !== routeName && routeName) {
            setCurrentRouteName(routeName);
            analytics.logScreenView(routeName);
            try {
              logger.info(`Navigation: ${previousRouteName} -> ${routeName}`);
            } catch {
              // Ignore logger errors during state change
            }
          }
        }}
      >
        {/* Re-mounted at either end of a support access (#879): no screen of
            the previous account stays open, still showing its data. */}
        <Stack.Navigator
          key={impersonating ? "session-impersonation" : "session-own"}
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: currentTheme.background },
            animation: "slide_from_right",
            gestureEnabled: true,
            animationDuration: 350,
            ...statusBarOptions(currentTheme),
          }}
        >
          {isLoggedIn ? (
            <>
              {/* App screens — only registered when authenticated */}
              <Stack.Screen name="Main" component={MainTabs} />

              {/* Competitions */}
              <Stack.Screen
                name="CompetitionDetail"
                component={CompetitionDetailScreen}
              />
              <Stack.Screen name="LiveResults" component={LiveResultsScreen} />
              <Stack.Screen name="WdsfEvent" component={WdsfEventScreen} />
              <Stack.Screen name="WdsfResults" component={WdsfResultsScreen} />
              <Stack.Screen
                name="VolunteerCheckin"
                component={VolunteerCheckinScreen}
                options={{ animation: "slide_from_bottom" }}
              />
              <Stack.Screen
                name="EventRegistrants"
                component={EventRegistrantsScreen}
              />
              <Stack.Screen name="SeatPicker" component={SeatPickerScreen} />

              {/* Club */}
              <Stack.Screen
                name="ClubDashboard"
                component={ClubDashboardScreen}
                options={{ animation: "slide_from_right" }}
              />
              <Stack.Screen
                name="ClubCompetitions"
                component={ClubCompetitionsScreen}
              />
              <Stack.Screen
                name="ClubCompetitionEditor"
                layout={modalLayout}
                component={ClubCompetitionFormScreen}
                options={{ presentation: "modal" }}
              />
              <Stack.Screen name="ClubMembers" component={ClubMembersScreen} />
              <Stack.Screen name="ClubCouples" component={ClubCouplesScreen} />
              <Stack.Screen
                name="ClubSoloTeams"
                component={ClubSoloTeamsScreen}
              />
              <Stack.Screen
                name="ClubSoloTeamDetail"
                component={ClubSoloTeamDetailScreen}
              />
              <Stack.Screen
                name="ClubMemberEditor"
                layout={modalLayout}
                component={ClubMemberEditorScreen}
                options={{ presentation: "modal" }}
              />
              <Stack.Screen
                name="ClubRegistrations"
                component={ClubRegistrationsScreen}
              />
              <Stack.Screen
                name="ClubRefundsDue"
                component={ClubRefundsDueScreen}
              />
              <Stack.Screen
                name="ClubMemberships"
                component={ClubMembershipsScreen}
              />
              <Stack.Screen
                name="ClubAnnouncements"
                component={ClubAnnouncementsScreen}
              />
              <Stack.Screen
                name="ClubResultsImport"
                component={ClubResultsImportScreen}
              />

              {/* Player & Performance */}
              <Stack.Screen
                name="PerformanceSetup"
                component={PerformanceSetupScreen}
              />
              <Stack.Screen
                name="PerformancePlayer"
                component={PerformancePlayerScreen}
                // No iOS swipe-back: leaving goes through the "Arrêter ?"
                // confirmation (the engine is a singleton that must be stopped).
                options={{ animation: "fade", gestureEnabled: false }}
              />
              <Stack.Screen
                name="AudioPlayer"
                layout={modalLayout}
                component={AudioPlayerScreen}
                options={{
                  presentation: "modal",
                  gestureEnabled: true,
                  gestureDirection: "vertical",
                }}
              />

              {/* Other */}
              <Stack.Screen
                name="SettingsPage"
                component={SettingsPageScreen}
              />
              <Stack.Screen
                name="Notifications"
                component={NotificationsScreen}
              />
              <Stack.Screen
                name="Scanner"
                layout={modalLayout}
                component={ScannerScreen}
                options={{
                  presentation: "fullScreenModal",
                  gestureEnabled: false,
                }}
              />
              <Stack.Screen
                name="LicenseClaim"
                component={LicenseClaimScreen}
              />
              <Stack.Screen
                name="LicenseRenewal"
                component={LicenseRenewalScreen}
              />
              <Stack.Screen
                name="ParentalConsent"
                component={ParentalConsentScreen}
              />
              <Stack.Screen
                name="PartnerSearch"
                component={PartnerSearchScreen}
              />
              <Stack.Screen
                name="PartnerSearchMe"
                component={MyPartnerProfileScreen}
              />
              <Stack.Screen
                name="PartnerProfile"
                component={PartnerProfileScreen}
              />
              <Stack.Screen
                name="PartnerMatch"
                component={PartnerMatchScreen}
              />
              <Stack.Screen
                name="PartnerMatches"
                component={PartnerMatchesScreen}
              />
              <Stack.Screen
                name="PartnerConversation"
                component={PartnerConversationScreen}
              />
              <Stack.Screen name="ViewCareer" component={ViewCareerScreen} />
              <Stack.Screen name="Regulations" component={RegulationsScreen} />
              <Stack.Screen
                name="TrackCorrectionsReview"
                component={TrackCorrectionsReviewScreen}
              />
              <Stack.Screen
                name="MyTrackCorrections"
                component={MyTrackCorrectionsScreen}
              />
            </>
          ) : (
            <>
              {/* Auth screens — only registered when NOT authenticated */}
              <Stack.Screen name="Login" component={LoginScreen} />
              <Stack.Screen name="Register" component={RegisterScreen} />
              <Stack.Screen
                name="ForgotPassword"
                component={ForgotPasswordScreen}
              />
              <Stack.Screen
                name="ResetPassword"
                component={ResetPasswordScreen}
              />
            </>
          )}
          {/* Documents légaux (#424) — accessibles connecté (Réglages) comme
            non connecté (lien CGU à l'inscription). */}
          <Stack.Screen name="Legal" component={LegalScreen} />
        </Stack.Navigator>
        {currentRouteName !== "PerformancePlayer" && (
          <MiniPlayer currentRouteName={currentRouteName} />
        )}
        {/* Acceptation CGU (#424), par compte (#894) — ne rend rien si la
          session a déjà accepté la version courante, ni hors session, ni en
          accès support. */}
        <CguAcceptanceModal
          active={isLoggedIn === true && !impersonating}
          isGuest={isGuest}
          onDecline={() => {
            auth
              .logout()
              .then(refreshAuth)
              .catch(() => {});
          }}
        />
        {/* Avis de mise à jour de la politique de confidentialité (#734) —
          information non bloquante, comptes connectés seulement. */}
        <PrivacyPolicyNotice
          eligible={isLoggedIn && !isGuest && !impersonating}
          onOpenPolicy={() =>
            navigationRef.current?.navigate("Legal", { doc: "privacy" })
          }
        />
      </NavigationContainer>
    </TopBannersLayout>
  );
};

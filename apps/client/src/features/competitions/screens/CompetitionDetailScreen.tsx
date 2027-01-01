import AsyncStorage from "@react-native-async-storage/async-storage";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  Share2,
} from "lucide-react-native";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  Switch,
  TouchableOpacity,
  View,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { AppButton } from "../../../components/AppButton";
import { AppText } from "../../../components/AppText";
import { BetaNotice } from "../../../components/BetaNotice";
import { COMPETITIONS_NOTICE } from "../../../constants/betaNotices";
import { BackButton } from "../../../components/BackButton";
import { PinnedHeader } from "../../../components/PinnedHeader";
import { FluidSegmentedTab } from "../../../components/FluidSegmentedTab";
import { useTheme } from "../../../context/ThemeContext";
import { RootStackParamList } from "../../../navigation/types";
import { analytics } from "../../../services/analytics";
import { ClubEventRegistrationModal } from "../../club/components/ClubEventRegistrationModal";
import { ClubService } from "../../club/services/ClubService";
import { CompetitionEventCard } from "../components/detail/CompetitionEventCard";
import { CompetitionEventGroupCard } from "../components/detail/CompetitionEventGroupCard";
import { CompetitionEventsSourceNotice } from "../components/detail/CompetitionEventsSourceNotice";
import { CompetitionInfoCard } from "../components/detail/CompetitionInfoCard";
import { CompetitionMapCard } from "../components/detail/CompetitionMapCard";
import { CompetitionPendingSection } from "../components/detail/CompetitionPendingSection";
import { CompetitionProgramSection } from "../components/detail/CompetitionProgramSection";
import { PartnerInputModal } from "../components/detail/PartnerInputModal";
import { styles } from "../components/detail/competition-detail.styles";
import { TimingList } from "../components/TimingList";
import type { Event } from "../context/CompetitionContext";
import { useCompetitionDetailLogic } from "../hooks/useCompetitionDetailLogic";
import { resultEventLabel } from "../hooks/useLiveResultsLogic";
import { useCurrentPartner } from "../../career/hooks/useCurrentPartner";
import { addCompetitionToCalendar } from "../utils/addToCalendar";
import { shareEvent } from "../utils/shareEvent";
import {
  getShownCompetitionStatus,
  offersRegistration,
} from "../utils/competitionCard";
import { groupEvents } from "../utils/eventGroups";
import { hasPlaceholderEvents } from "../utils/eventsSourceNotice";
import { hasSeatsForSale } from "../utils/seatPlan";
import {
  clearDeadlineStorage,
  deadlineStorageKey,
  scheduleDeadlineNotification,
} from "../../../utils/scheduleDeadlineNotification";
import { eventAgeLabel } from "../../../utils/ageGroup";
import { formatDiscipline } from "@ffd-connect/shared";

type Tab = "EVENTS" | "TIMING";

type Props = NativeStackScreenProps<RootStackParamList, "CompetitionDetail">;

/** Top margin of the first card (`infoCard` in competition-detail.styles). */
const FIRST_CARD_TOP_MARGIN = 16;

export const CompetitionDetailScreen = ({ route, navigation }: Props) => {
  const { competitionId } = route.params;
  const { state, actions } = useCompetitionDetailLogic(
    competitionId,
    navigation,
  );
  // Couple event without a registered partner: say why and where to add one
  // (#858). Only licensees have the Career tab that manages partnerships.
  const currentPartner = useCurrentPartner(state.userRole === "LICENSEE");
  const [activeTab, setActiveTab] = useState<Tab>("EVENTS");
  const [eligibleOnly, setEligibleOnly] = useState(false);
  const { theme: currentTheme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const [headerH, setHeaderH] = useState(insets.top + 56);

  useEffect(() => {
    if (state.details?.id) {
      analytics.logEvent("competition_view", {
        competition_id: state.details.id,
      });
    }
  }, [state.details?.id]);

  // Feature 3: schedule local notification for registration deadline
  const deadlineScheduled = useRef(false);
  useEffect(() => {
    if (deadlineScheduled.current) return;
    const details = state.details;
    if (!details?.id || !details.registrationDeadline) return;

    const deadline = new Date(details.registrationDeadline);
    const threeDaysBefore = new Date(
      deadline.getTime() - 3 * 24 * 60 * 60 * 1000,
    );
    if (threeDaysBefore <= new Date()) {
      // Deadline passée ou trop proche : le rappel a sonné ou ne sonnera
      // jamais — purge la clé de planification devenue obsolète (#300).
      void clearDeadlineStorage(details.id);
      return;
    }

    deadlineScheduled.current = true;
    const storageKey = deadlineStorageKey(details.id);

    void (async () => {
      try {
        const existing = await AsyncStorage.getItem(storageKey);
        if (existing) return; // already scheduled

        const notifId = await scheduleDeadlineNotification(
          details.id,
          details.title,
          details.registrationDeadline!,
        );
        if (notifId) {
          await AsyncStorage.setItem(storageKey, notifId);
        }
      } catch {
        // Silently ignore — notification is best-effort
      }
    })();
  }, [state.details]);

  const [addingCalendar, setAddingCalendar] = useState(false);
  const handleAddToCalendar = async () => {
    if (!state.details || addingCalendar) return;
    setAddingCalendar(true);
    try {
      await addCompetitionToCalendar(state.details);
    } finally {
      setAddingCalendar(false);
    }
  };

  const renderHeader = () => (
    <PinnedHeader
      theme={currentTheme}
      isDark={isDark}
      title={state.details?.title ?? "Compétition"}
      onHeightChange={setHeaderH}
      left={<BackButton onPress={() => navigation.goBack()} />}
      right={
        <View style={styles.headerActions}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Partager"
            accessibilityHint="Envoie le nom, la date et le lieu de la compétition"
            disabled={!state.details}
            onPress={() => {
              if (!state.details) return;
              const { title, date, city, location } = state.details;
              void shareEvent({
                title,
                startsAt: date,
                place: city ?? location,
              });
            }}
            style={[
              styles.circleButton,
              {
                borderColor: currentTheme.border,
                backgroundColor: isDark ? "rgba(255,255,255,0.05)" : "#F5F5F5",
                opacity: state.details ? 1 : 0.5,
              },
            ]}
            testID="competition-detail-share-button"
          >
            <Share2 color={currentTheme.primary} size={20} />
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Ajouter au calendrier"
            accessibilityHint="Ajoute cette compétition à votre calendrier"
            disabled={addingCalendar}
            onPress={() => {
              handleAddToCalendar().catch(() => {});
            }}
            style={[
              styles.circleButton,
              {
                borderColor: currentTheme.border,
                backgroundColor: isDark ? "rgba(255,255,255,0.05)" : "#F5F5F5",
                opacity: addingCalendar ? 0.5 : 1,
              },
            ]}
            testID="competition-detail-calendar-button"
          >
            {addingCalendar ? (
              <ActivityIndicator size="small" color={currentTheme.primary} />
            ) : (
              <CalendarIcon color={currentTheme.primary} size={22} />
            )}
          </TouchableOpacity>
        </View>
      }
    />
  );

  if (state.loading || !state.details) {
    return (
      <SafeAreaView style={styles.flexOne} edges={["left", "right"]}>
        <View
          style={[
            styles.mainContainer,
            { backgroundColor: currentTheme.background },
          ]}
        >
          <View style={[styles.loadingContainer, { paddingTop: headerH }]}>
            {state.waitingForNetwork ? (
              <AppText
                variant="body"
                color={currentTheme.textSecondary}
                align="center"
                style={styles.waitingForNetwork}
                accessibilityLiveRegion="polite"
              >
                Pas de connexion. Cette compétition s'affichera dès que le
                réseau reviendra.
              </AppText>
            ) : (
              <ActivityIndicator
                color={currentTheme.primary}
                testID="competition-detail-loading"
                accessibilityLabel="Chargement de la compétition"
                accessibilityHint="Le détail s'affichera dès qu'il sera chargé"
              />
            )}
          </View>
          {renderHeader()}
        </View>
      </SafeAreaView>
    );
  }

  const status = getShownCompetitionStatus(state.details);
  const showResults = status === "PAST" || status === "LIVE";
  const showRegistration = offersRegistration(state.details);
  const isOrganizer = state.userRole === "CLUB";
  // Staff and admins do not enter: no eligibility, no registration (#1472).
  // One already registered (from a dancer profile) can still withdraw.
  const canEnter = state.userRole === "LICENSEE" || state.isGuest;
  // Licensee filter: only offered when some event is actually closed.
  const showEligibleFilter =
    state.userRole === "LICENSEE" &&
    showRegistration &&
    state.details.events.some((e) => !actions.isEligible(e).eligible);
  const visibleEvents =
    showEligibleFilter && eligibleOnly
      ? state.details.events.filter((e) => actions.isEligible(e).eligible)
      : state.details.events;
  const eventGroups = groupEvents(visibleEvents);
  const detailsId = state.details.id;
  const live = status === "LIVE";
  const openResults = (event?: Event) =>
    navigation.navigate("LiveResults", {
      competitionId: detailsId,
      ...(event && { eventId: event.id, eventLabel: resultEventLabel(event) }),
      ...(live && { live }),
    });
  // Seat booking (#453): participants only (a club organises, a guest has no
  // account to pay with), while the competition is still ahead or running.
  const showSeatBooking =
    !isOrganizer &&
    !state.isGuest &&
    (status === "UPCOMING" || live) &&
    hasSeatsForSale(state.details.layout);

  return (
    <SafeAreaView style={styles.flexOne} edges={["left", "right"]}>
      <View
        style={[
          styles.mainContainer,
          { backgroundColor: currentTheme.background },
        ]}
      >
        <ScrollView
          style={[
            styles.container,
            { backgroundColor: currentTheme.background },
          ]}
          // headerH already includes the header's fade tail and the first card
          // (CompetitionInfoCard) carries its own top margin: adding both on top
          // of headerH left a large empty band under the header.
          contentContainerStyle={{
            paddingTop: Math.max(0, headerH - FIRST_CARD_TOP_MARGIN),
          }}
          testID="competition-detail-scroll-view"
        >
          {status === "CANCELLED" && (
            <View style={styles.cancelledBadge}>
              <View
                accessible
                accessibilityRole="alert"
                style={[
                  styles.delayBadge,
                  styles.alignSelfStart,
                  { backgroundColor: currentTheme.colors.error },
                ]}
                testID="competition-detail-cancelled"
              >
                <AlertTriangle color="white" size={14} />
                <AppText variant="caption" weight="600" color="white">
                  Cette compétition est annulée
                </AppText>
              </View>
            </View>
          )}

          <CompetitionInfoCard
            currentTheme={currentTheme}
            details={state.details}
          />

          {/* Beta: informative only, not connected to the federation
              registrations yet. */}
          <BetaNotice
            title={COMPETITIONS_NOTICE.title}
            message={COMPETITIONS_NOTICE.message}
            style={styles.betaNotice}
            testID="competition-detail-beta-notice"
          />

          <CompetitionMapCard
            currentTheme={currentTheme}
            details={state.details}
          />

          {showSeatBooking && (
            <View style={styles.seatBooking}>
              <AppButton
                title="Choisir ma place"
                variant="outline"
                onPress={() =>
                  navigation.navigate("SeatPicker", {
                    competitionId: detailsId,
                  })
                }
                accessibilityHint="Ouvre le plan de salle pour réserver une place"
                testID="competition-detail-seat-booking"
              />
            </View>
          )}

          {!!(state.details.delayMinutes && state.details.delayMinutes > 0) && (
            <View style={styles.delayBadgeContainer}>
              <View
                // Spoken as one sentence; polite live region so TalkBack
                // reads a delay that appears while the screen is open.
                accessible
                accessibilityRole="alert"
                accessibilityLabel={`Retard estimé : ${state.details.delayMinutes} minutes`}
                accessibilityHint="Les horaires annoncés sont décalés d'autant"
                accessibilityLiveRegion="polite"
                style={[
                  styles.delayBadge,
                  styles.alignSelfStart,
                  // White caption: the deep red stays AA in dark mode too.
                  { backgroundColor: currentTheme.colors.error },
                ]}
              >
                <AlertTriangle color="white" size={14} />
                <AppText variant="caption" weight="600" color="white">
                  Retard estimé : {state.details.delayMinutes} min
                </AppText>
              </View>
            </View>
          )}

          {/* Tabs */}
          {status !== "PAST" && (
            <View style={styles.tabContainer}>
              <FluidSegmentedTab
                options={[
                  { label: "Épreuves", value: "EVENTS" },
                  { label: "Timing", value: "TIMING" },
                ]}
                activeValue={activeTab}
                onChange={(value) => setActiveTab(value as Tab)}
                testID="competition-detail-tabs"
              />
            </View>
          )}

          {/* Inscriptions en attente (club, mode validation manuelle) */}
          {state.showPendingSection && (
            <CompetitionPendingSection
              currentTheme={currentTheme}
              pendingRegistrations={state.pendingRegistrationsForCompetition}
              handleConfirmRegistration={actions.handleConfirmRegistration}
              handleUnregisterMember={actions.handleUnregisterMember}
            />
          )}

          {/* Content */}
          {activeTab === "EVENTS" ? (
            <>
              <CompetitionProgramSection
                type={state.details.type}
                eventsDescription={state.details.eventsDescription}
                programUrl={state.details.programUrl}
                registrationUrl={state.details.registrationUrl}
                circularUrl={state.details.circularUrl ?? undefined}
              />
              <CompetitionEventsSourceNotice
                ffdId={state.details.ffdId}
                eventsSource={state.details.eventsSource}
                circularUrl={state.details.circularUrl}
              />
              {hasPlaceholderEvents(state.details) ? (
                // Placeholder events are not listed as if they were real; the
                // results (per competition) stay reachable once it has started.
                showResults ? (
                  <View style={styles.resultsOnly}>
                    <AppButton
                      title="Résultats"
                      variant="outline"
                      onPress={() => openResults()}
                      accessibilityHint="Ouvre les résultats de la compétition"
                      testID="competition-detail-results"
                    />
                  </View>
                ) : null
              ) : (
                <>
                  {showEligibleFilter && (
                    <View style={styles.eligibleOnlyRow}>
                      <AppText
                        variant="body"
                        color={currentTheme.text}
                        // Large text wraps: it pushed the switch off screen.
                        style={styles.flexOne}
                        // The Switch carries the same name: no double reading.
                        accessibilityElementsHidden
                        importantForAccessibility="no"
                      >
                        Épreuves éligibles uniquement
                      </AppText>
                      <Switch
                        testID="competition-detail-eligible-only"
                        accessibilityLabel="Afficher uniquement les épreuves éligibles"
                        accessibilityHint="Masque les épreuves auxquelles vous ne pouvez pas participer"
                        trackColor={{
                          false: "#767577",
                          true: currentTheme.primary,
                        }}
                        value={eligibleOnly}
                        onValueChange={setEligibleOnly}
                      />
                    </View>
                  )}
                  <View
                    style={styles.eventsList}
                    testID="competition-detail-events-list"
                  >
                    {eventGroups.length === 0 && showEligibleFilter && (
                      <AppText
                        variant="body"
                        color={currentTheme.textSecondary}
                        accessibilityLiveRegion="polite"
                        testID="competition-detail-no-eligible-event"
                      >
                        Aucune épreuve de cette compétition ne correspond à
                        votre profil. Désactivez le filtre pour voir toutes les
                        épreuves.
                      </AppText>
                    )}
                    {eventGroups.map((group) => (
                      <CompetitionEventGroupCard
                        key={group.key}
                        currentTheme={currentTheme}
                        group={group}
                        renderEvent={(event, variantLabel) => (
                          <CompetitionEventCard
                            key={event.id}
                            currentTheme={currentTheme}
                            event={event}
                            isRegistered={state.myRegistrations.includes(
                              event.id,
                            )}
                            eligibility={actions.isEligible(event)}
                            isOrganizer={isOrganizer}
                            canEnter={
                              canEnter ||
                              (!isOrganizer &&
                                state.myRegistrations.includes(event.id))
                            }
                            canSelfRegister={state.canSelfRegister}
                            showResults={showResults}
                            showRegistration={showRegistration}
                            noResults={
                              state.eventIdsWithResults?.includes(event.id) ===
                              false
                            }
                            onNavigateResults={() => openResults(event)}
                            onRegister={actions.handleRegister}
                            onUnregister={actions.handleUnregister}
                            onSignInToRegister={
                              state.isGuest
                                ? actions.handleGuestSignInToRegister
                                : undefined
                            }
                            pendingAction={
                              state.pendingRegistrationActions[event.id]
                            }
                            variantLabel={variantLabel}
                          />
                        )}
                      />
                    ))}
                  </View>
                </>
              )}
            </>
          ) : (
            <View
              style={styles.timingContainer}
              testID="competition-detail-timing-list"
            >
              <TimingList
                schedule={state.details.schedule}
                myEventIds={state.myRegistrations}
                delayMinutes={state.details.delayMinutes}
              />
            </View>
          )}
        </ScrollView>
        {renderHeader()}
      </View>

      {state.selectedEventForRegistration && (
        <ClubEventRegistrationModal
          visible={state.userRole === "CLUB"}
          event={state.selectedEventForRegistration}
          onClose={() => actions.setSelectedEventForRegistration(null)}
          eligibleMembers={state.clubMembers.filter((m) => {
            const ev = state.selectedEventForRegistration;
            if (!ev) return false;
            return ClubService.checkEligibility(m, {
              category: ev.category,
              ageGroup: ev.ageGroup,
              ageGroups: ev.ageGroups,
              level: ev.level ?? undefined,
              eventKind: (ev as { eventKind?: string }).eventKind,
            });
          })}
          onRegisterMembers={actions.handleRegisterMembers}
          isSaving={state.isRegisteringMembers}
        />
      )}

      {/* Modal partenaire pour inscription en couple (licencié) */}
      {state.partnerInputEvent && (
        <PartnerInputModal
          visible={!!state.partnerInputEvent}
          eventLabel={`${formatDiscipline(state.partnerInputEvent.category)} ${eventAgeLabel(state.partnerInputEvent)}`}
          onConfirm={actions.handleConfirmPartnerRegistration}
          onClose={actions.clearPartnerInput}
          partner={currentPartner}
          onManagePartner={() => {
            actions.clearPartnerInput();
            // Back to the existing tabs (navigate would push a second copy).
            navigation.popTo("Main", { screen: "Career" });
          }}
          theme={currentTheme}
        />
      )}
    </SafeAreaView>
  );
};

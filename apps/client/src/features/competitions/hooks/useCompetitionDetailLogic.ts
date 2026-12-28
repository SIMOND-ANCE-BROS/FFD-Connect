import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert } from "react-native";
import {
  ERROR_MESSAGES,
  SUCCESS_MESSAGES,
} from "../../../constants/errorMessages";
import { useSignInAndReturn } from "../../../navigation/authReturn";
import { RootStackParamList } from "../../../navigation/types";
import { analytics } from "../../../services/analytics";
import { createLogger } from "../../../utils/logger";
import {
  currentSessionGeneration,
  isSameSession,
} from "../../../utils/sessionGeneration";
import { syncCompetitionEveReminder } from "../../../utils/competitionEveReminder";
import {
  cancelDeadlineNotificationForCompetition,
  clearDeadlineMarker,
} from "../../../utils/scheduleDeadlineNotification";
import { useAuthRepository, UserRole } from "../../auth/context/AuthContext";
import { AuthConfig } from "../../auth/services/AuthService";
import { useClubRepository } from "../../club/context/ClubContext";
import {
  ClubPendingRegistration,
  CompetitionRegistration,
  Event,
  useCompetitionRepository,
} from "../context/CompetitionContext";
import {
  ClubService,
  type ClubRegistrationMode,
} from "../../club/services/ClubService";
import { useOfflineQueueStore } from "../../../stores/offlineQueue.store";
import type { CompetitionLevelProfile } from "../../../utils/competitionLevel";
import { getShownCompetitionStatus } from "../utils/competitionCard";
import { evaluateLocalEligibility } from "../utils/localEligibility";
import {
  activeRegistrationEventIds,
  applyPendingRegistrations,
  eventRecapLabel,
  getPendingRegistrationActions,
  QUEUE_MESSAGES,
  RegistrationDeadlinePassedError,
  submitRegistrationAction,
  type RegistrationAction,
  type SubmitOutcome,
  refusalMessageOf,
} from "../services/registrationQueue";

const logger = createLogger("useCompetitionDetailLogic");

type CompetitionDetailScreenNavigationProp = NativeStackNavigationProp<
  RootStackParamList,
  "CompetitionDetail"
>;

export const useCompetitionDetailLogic = (
  competitionId: string,
  navigation: CompetitionDetailScreenNavigationProp,
) => {
  const {
    getCompetitionDetails,
    getCompetitionDetailsForUser,
    registerForEvent,
    unregisterFromEvent,
    getResults,
    getUserRegistrations,
    getClubPendingRegistrations,
    registerMember,
    confirmRegistration,
    unregisterMember,
  } = useCompetitionRepository();
  const auth = useAuthRepository();
  const clubRepository = useClubRepository();
  const signInAndReturn = useSignInAndReturn();

  const queryClient = useQueryClient();

  /** Stored session + per-discipline levels (from /users/me) for the local eligibility fallback. */
  const [userProfile, setUserProfile] = useState<
    (AuthConfig & CompetitionLevelProfile) | null
  >(null);
  const [userRole, setUserRole] = useState<UserRole>("GUEST");
  const [selectedEventForRegistration, setSelectedEventForRegistration] =
    useState<Event | null>(null);
  /** Épreuve en couple : modal pour saisir le nom du partenaire avant inscription */
  const [partnerInputEvent, setPartnerInputEvent] = useState<Event | null>(
    null,
  );

  // Queries — pour un licencié, on charge le détail avec éligibilité serveur (GET /for-user)
  const {
    data: details,
    isLoading: isDetailsLoading,
    isError: isDetailsError,
    isPaused: isDetailsPaused,
  } = useQuery({
    queryKey: ["competition", competitionId, userRole],
    queryFn: () =>
      userRole === "LICENSEE" && getCompetitionDetailsForUser
        ? getCompetitionDetailsForUser(competitionId)
        : getCompetitionDetails(competitionId),
    enabled: !!competitionId,
  });

  // Which events of a past competition have results: only their ids are kept,
  // the query cache is persisted and must not store names. Unknown (loading,
  // offline, error) stays undefined.
  const { data: eventIdsWithResults } = useQuery({
    queryKey: ["competitionResultEvents", competitionId],
    queryFn: async () => {
      const results = await getResults(competitionId);
      return [...new Set(results.map((result) => result.eventId))];
    },
    enabled: !!details && getShownCompetitionStatus(details) === "PAST",
  });

  useEffect(() => {
    if (isDetailsError) {
      Alert.alert("Erreur", ERROR_MESSAGES.COMPETITION_LOAD_FAILED);
      navigation.goBack();
    }
  }, [isDetailsError, navigation]);

  const { data: myRegistrationsRaw, isLoading: isRegLoading } = useQuery({
    queryKey: ["myRegistrations"],
    queryFn: () => getUserRegistrations(),
    enabled: userRole !== "GUEST" && userRole !== "CLUB",
  });

  // Offline queue (#416): actions waiting for the network are overlaid on
  // the server list, so the UI shows them as done ("En attente de réseau")
  // and rolls back by itself when a replay is rejected (entry removed).
  const queuedItems = useOfflineQueueStore((s) => s.items);
  const pendingRegistrationActions = useMemo(
    () => getPendingRegistrationActions(queuedItems, competitionId),
    [queuedItems, competitionId],
  );
  const myRegistrations = useMemo(
    () =>
      applyPendingRegistrations(
        activeRegistrationEventIds(myRegistrationsRaw),
        pendingRegistrationActions,
      ),
    [myRegistrationsRaw, pendingRegistrationActions],
  );

  // Reminder the day before (#1459): follows the server's registrations, so
  // an unregistration or a new date is taken into account here too.
  useEffect(() => {
    if (!details || !myRegistrationsRaw) return;
    const eventIds = new Set(details.events.map((event) => event.id));
    void syncCompetitionEveReminder(
      details,
      myRegistrationsRaw.some(
        (r) => r.status === "CONFIRMED" && eventIds.has(r.eventId),
      ),
    );
  }, [details, myRegistrationsRaw]);

  const { data: clubMembers = [], isLoading: isClubMembersLoading } = useQuery({
    queryKey: ["clubMembers"],
    queryFn: () => clubRepository.getMembers(),
    enabled: userRole === "CLUB",
  });

  const { data: clubRegistrationMode, isLoading: isClubModeLoading } = useQuery(
    {
      queryKey: ["clubRegistrationMode"],
      // Own route since #665 (no longer read from the HelloAsso status).
      queryFn: () =>
        ClubService.getMyClubRegistrationMode().then(
          (r) => r.registrationMode ?? "MEMBERS_AUTO_CONFIRM",
        ),
      enabled: userRole === "CLUB",
    },
  );

  const { data: myClubRegistrationMode } = useQuery({
    queryKey: ["myClubRegistrationMode"],
    queryFn: () =>
      ClubService.getMyClubRegistrationMode().then((r) => r.registrationMode),
    enabled: userRole !== "GUEST" && userRole !== "CLUB",
  });

  const { data: clubPendingRegistrations = [], isLoading: isPendingLoading } =
    useQuery({
      queryKey: ["clubPendingRegistrations"],
      queryFn: () => getClubPendingRegistrations(),
      enabled: userRole === "CLUB",
    });

  const pendingRegistrationsForCompetition = clubPendingRegistrations.filter(
    (r: ClubPendingRegistration) => r.event.competitionId === competitionId,
  );

  const canSelfRegister =
    myClubRegistrationMode === undefined
      ? undefined
      : myClubRegistrationMode !== "CLUB_ONLY";

  const isOrganizedByMyClub =
    userRole === "CLUB" &&
    !!userProfile?.clubName &&
    !!details?.organizer &&
    userProfile.clubName.trim().toLowerCase() ===
      String(details.organizer).trim().toLowerCase();

  const loading =
    isDetailsLoading ||
    isRegLoading ||
    isClubMembersLoading ||
    (userRole === "CLUB" && (isClubModeLoading || isPendingLoading));

  useEffect(() => {
    const loadProfileAndRole = async () => {
      try {
        const config = await auth.getAuthConfig();
        setUserRole(config.role);
        // Licencié : charger /users/me pour l'éligibilité locale — les niveaux
        // par discipline ne sont pas stockés dans la session, et category/
        // ageGroup peuvent manquer (ancien login).
        if (config.role === "LICENSEE") {
          try {
            const profile = await auth.getProfile();
            setUserProfile({
              ...config,
              category: profile.category ?? config.category,
              ageGroup: profile.ageGroup ?? config.ageGroup,
              competitionLevelLatin: profile.competitionLevelLatin,
              competitionLevelStandard: profile.competitionLevelStandard,
            });
          } catch {
            setUserProfile(config);
          }
        } else {
          setUserProfile(config);
        }
      } catch (error) {
        logger.error("Error loading profile/role", error);
      }
    };
    loadProfileAndRole().catch(() => {});
  }, [auth]);

  const isEligible = useCallback(
    (event: Event) => {
      if (userRole === "GUEST") return { eligible: false, reason: "GUEST" };
      // Si l’API a renvoyé l’éligibilité (GET /for-user), on l’utilise en priorité
      if (event.eligibility != null) {
        return {
          eligible: event.eligibility.eligible,
          reason: event.eligibility.reason,
        };
      }
      if (!userProfile) return { eligible: false, reason: "LOADING" };

      // Same discipline rule as the backend (Ten Dance = both disciplines).
      return evaluateLocalEligibility(event, userProfile);
    },
    [userRole, userProfile],
  );

  /**
   * The action did not reach the server (queued, collapsed or duplicate):
   * restore the server cache — the queue overlay is the only pending source,
   * which keeps rollback exact if the replay is rejected later.
   */
  const onQueuedOutcome = (
    action: RegistrationAction,
    outcome: SubmitOutcome,
    previousRegistrations: CompetitionRegistration[] | undefined,
  ) => {
    queryClient.setQueryData(["myRegistrations"], previousRegistrations);
    if (outcome.status === "queued") {
      Alert.alert(
        QUEUE_MESSAGES.QUEUED_TITLE,
        action === "register"
          ? QUEUE_MESSAGES.QUEUED_REGISTER
          : QUEUE_MESSAGES.QUEUED_UNREGISTER,
      );
    } else if (outcome.status === "collapsed") {
      Alert.alert(QUEUE_MESSAGES.COLLAPSED_TITLE, QUEUE_MESSAGES.COLLAPSED);
    } else {
      Alert.alert(QUEUE_MESSAGES.QUEUED_TITLE, QUEUE_MESSAGES.DUPLICATE);
    }
  };

  /** Names shown in the replay recap when the action is queued (#859). */
  const recapLabelsFor = (eventId: string) => {
    const event = details?.events.find((e) => e.id === eventId);
    return {
      competitionTitle: details?.title,
      eventLabel: event ? eventRecapLabel(event) : undefined,
    };
  };

  // Mutations
  // `networkMode: "always"` on register/unregister (#285): onlineManager is
  // wired to NetInfo (queryClient.tsx), so the default "online" mode would
  // PAUSE these mutations offline — submitRegistrationAction never runs, the
  // action is never written to the persisted offline queue (lost if the app
  // is killed), and on reconnection the paused mutation resumes as a direct
  // send ("Succès") instead of the queue replay ("Connexion rétablie").
  // submitRegistrationAction handles offline itself, so it must always run.
  const registerMutation = useMutation({
    networkMode: "always",
    mutationFn: ({
      eventId,
      partnerName,
      sessionGeneration,
    }: {
      eventId: string;
      partnerName?: string;
      /** Identity the user acted under (#902): recorded at the tap. */
      sessionGeneration: number;
    }) =>
      submitRegistrationAction(
        "register",
        {
          competitionId,
          eventId,
          partnerName,
          registrationDeadline: details?.registrationDeadline,
          ...recapLabelsFor(eventId),
        },
        () =>
          registerForEvent(
            competitionId,
            eventId,
            partnerName,
            sessionGeneration,
          ),
        useOfflineQueueStore.getState().items,
        sessionGeneration,
      ),
    onMutate: async ({ eventId, sessionGeneration }) => {
      // Identity the cache writes below — and the request — belong to
      // (#892, #902).
      await queryClient.cancelQueries({ queryKey: ["myRegistrations"] });
      const previousRegistrations =
        queryClient.getQueryData<CompetitionRegistration[]>([
          "myRegistrations",
        ]) ?? [];
      if (isSameSession(sessionGeneration)) {
        queryClient.setQueryData<CompetitionRegistration[]>(
          ["myRegistrations"],
          [...previousRegistrations, { eventId } as CompetitionRegistration],
        );
      }
      return { previousRegistrations, sessionGeneration };
    },
    onError: (err, _variables, context) => {
      // Session over since (#892): the rollback would put the previous
      // account's registrations back into the emptied cache. Nothing to say
      // either — the screen that asked is gone.
      if (!isSameSession(context?.sessionGeneration)) return;
      queryClient.setQueryData(
        ["myRegistrations"],
        context?.previousRegistrations,
      );
      if (err instanceof RegistrationDeadlinePassedError) {
        Alert.alert(
          QUEUE_MESSAGES.DEADLINE_TITLE,
          QUEUE_MESSAGES.DEADLINE_PASSED,
        );
        return;
      }
      Alert.alert(
        "Erreur",
        refusalMessageOf(err) ?? ERROR_MESSAGES.REGISTRATION_FAILED,
      );
    },
    onSettled: (_data, _error, _variables, context) => {
      if (!isSameSession(context?.sessionGeneration)) return;
      queryClient
        .invalidateQueries({ queryKey: ["myRegistrations"] })
        .catch(() => {});
    },
    onSuccess: (outcome, _variables, context) => {
      if (!isSameSession(context.sessionGeneration)) return;
      if (outcome.status !== "sent") {
        onQueuedOutcome("register", outcome, context.previousRegistrations);
        return;
      }
      // Inscrit → le rappel de deadline devient du bruit : annule + marque
      // pour empêcher une replanification à la prochaine visite (#300).
      void cancelDeadlineNotificationForCompetition(competitionId);
      // PENDING = le club doit valider : ne pas annoncer « confirmée » (#549).
      if (outcome.result === "PENDING") {
        Alert.alert(
          SUCCESS_MESSAGES.REGISTRATION_PENDING_TITLE,
          SUCCESS_MESSAGES.REGISTRATION_PENDING,
        );
        return;
      }
      Alert.alert("Succès", SUCCESS_MESSAGES.REGISTRATION_SUCCESS);
    },
  });

  const unregisterMutation = useMutation({
    networkMode: "always",
    mutationFn: ({
      eventId,
      sessionGeneration,
    }: {
      eventId: string;
      /** Identity the user acted under (#902): recorded at the tap. */
      sessionGeneration: number;
    }) =>
      submitRegistrationAction(
        "unregister",
        { competitionId, eventId, ...recapLabelsFor(eventId) },
        () => unregisterFromEvent(competitionId, eventId, sessionGeneration),
        useOfflineQueueStore.getState().items,
        sessionGeneration,
      ),
    onMutate: async ({ eventId, sessionGeneration }) => {
      // Identity the cache writes below — and the request — belong to
      // (#892, #902).
      await queryClient.cancelQueries({ queryKey: ["myRegistrations"] });
      const previousRegistrations =
        queryClient.getQueryData<CompetitionRegistration[]>([
          "myRegistrations",
        ]) ?? [];
      if (isSameSession(sessionGeneration)) {
        queryClient.setQueryData<CompetitionRegistration[]>(
          ["myRegistrations"],
          previousRegistrations.filter((r) => r.eventId !== eventId),
        );
      }
      return { previousRegistrations, sessionGeneration };
    },
    onError: (err, _variables, context) => {
      // Session over since (#892): see registerMutation.
      if (!isSameSession(context?.sessionGeneration)) return;
      queryClient.setQueryData(
        ["myRegistrations"],
        context?.previousRegistrations,
      );
      Alert.alert(
        "Erreur",
        refusalMessageOf(err) ?? ERROR_MESSAGES.UNREGISTRATION_FAILED,
      );
    },
    onSettled: (_data, _error, _variables, context) => {
      if (!isSameSession(context?.sessionGeneration)) return;
      queryClient
        .invalidateQueries({ queryKey: ["myRegistrations"] })
        .catch(() => {});
    },
    onSuccess: (outcome, _variables, context) => {
      if (!isSameSession(context.sessionGeneration)) return;
      if (outcome.status !== "sent") {
        onQueuedOutcome("unregister", outcome, context.previousRegistrations);
        return;
      }
      // Désinscrit → retire le marqueur "inscrit" pour qu'une future visite
      // replanifie le rappel de deadline (#300).
      void clearDeadlineMarker(competitionId);
      Alert.alert("Succès", SUCCESS_MESSAGES.UNREGISTRATION_SUCCESS);
    },
  });

  const registerMemberMutation = useMutation({
    mutationFn: ({
      eventId,
      userId,
      partnerName,
    }: {
      eventId: string;
      userId: string;
      partnerName?: string;
    }) => registerMember(eventId, userId, partnerName),
    onSuccess: () => {
      queryClient
        .invalidateQueries({
          queryKey: ["clubPendingRegistrations"],
        })
        .catch(() => {});
      queryClient
        .invalidateQueries({
          queryKey: ["competition", competitionId],
        })
        .catch(() => {});
      setSelectedEventForRegistration(null);
      Alert.alert("Succès", "Membre(s) inscrit(s).");
    },
    onError: () => Alert.alert("Erreur", "Impossible d’inscrire le membre."),
  });

  const confirmRegistrationMutation = useMutation({
    mutationFn: (registrationId: string) => confirmRegistration(registrationId),
    onSuccess: () => {
      queryClient
        .invalidateQueries({
          queryKey: ["clubPendingRegistrations"],
        })
        .catch(() => {});
      queryClient
        .invalidateQueries({
          queryKey: ["competition", competitionId],
        })
        .catch(() => {});
      Alert.alert("Succès", "Inscription validée.");
    },
    onError: () => Alert.alert("Erreur", "Impossible de valider."),
  });

  const unregisterMemberMutation = useMutation({
    mutationFn: ({ eventId, userId }: { eventId: string; userId: string }) =>
      unregisterMember(eventId, userId),
    onSuccess: () => {
      queryClient
        .invalidateQueries({
          queryKey: ["clubPendingRegistrations"],
        })
        .catch(() => {});
      queryClient
        .invalidateQueries({
          queryKey: ["competition", competitionId],
        })
        .catch(() => {});
      Alert.alert("Succès", "Membre désinscrit.");
    },
    onError: () => Alert.alert("Erreur", "Impossible de désinscrire."),
  });

  const handleRegister = (event: Event) => {
    // Funnel start (#484): « S'inscrire » tapped on an event, before the
    // partner / members step. The usage recorder honours the opt-out.
    analytics.logEvent("registration_start", {
      competition_id: competitionId,
      event_id: event.id,
    });
    if (userRole === "CLUB") {
      setSelectedEventForRegistration(event);
      return;
    }
    const isCoupleEvent = event.eventType === "COUPLE" || !event.eventType;
    if (isCoupleEvent) {
      setPartnerInputEvent(event);
      return;
    }
    registerMutation.mutate({
      eventId: event.id,
      sessionGeneration: currentSessionGeneration(),
    });
  };

  const handleConfirmPartnerRegistration = (partnerName: string) => {
    if (!partnerInputEvent?.id) return;
    const trimmed = partnerName.trim();
    if (!trimmed) {
      Alert.alert("Erreur", "Indiquez le nom de votre partenaire.");
      return;
    }
    registerMutation.mutate({
      eventId: partnerInputEvent.id,
      partnerName: trimmed,
      sessionGeneration: currentSessionGeneration(),
    });
    setPartnerInputEvent(null);
  };

  const clearPartnerInput = () => setPartnerInputEvent(null);

  const handleUnregister = (event: Event) => {
    unregisterMutation.mutate({
      eventId: event.id,
      sessionGeneration: currentSessionGeneration(),
    });
  };

  const handleRegisterMembers = async (
    memberIds: string[],
    partnerName?: string,
  ) => {
    const event = selectedEventForRegistration;
    if (!event || memberIds.length === 0) return;
    for (const userId of memberIds) {
      await registerMemberMutation.mutateAsync({
        eventId: event.id,
        userId,
        partnerName,
      });
    }
  };

  const handleConfirmRegistration = (registrationId: string) => {
    confirmRegistrationMutation.mutate(registrationId);
  };

  const handleUnregisterMember = (eventId: string, userId: string) => {
    unregisterMemberMutation.mutate({ eventId, userId });
  };

  const showPendingSection =
    userRole === "CLUB" &&
    (clubRegistrationMode as ClubRegistrationMode) ===
      "CLUB_AND_MEMBERS_PENDING" &&
    pendingRegistrationsForCompetition.length > 0;

  // Guest tapping « S'inscrire »: sign in, then come back here (#20).
  const handleGuestSignInToRegister = useCallback(() => {
    void signInAndReturn({
      screen: "CompetitionDetail",
      params: { competitionId },
    });
  }, [signInAndReturn, competitionId]);

  return {
    state: {
      details,
      loading,
      myRegistrations,
      pendingRegistrationActions,
      userRole,
      clubMembers,
      selectedEventForRegistration,
      partnerInputEvent,
      isGuest: userRole === "GUEST",
      clubRegistrationMode,
      pendingRegistrationsForCompetition,
      showPendingSection,
      isRegisteringMembers: registerMemberMutation.isPending,
      canSelfRegister,
      isOrganizedByMyClub,
      eventIdsWithResults,
      // Never read and no network: the query resumes by itself (#1404).
      waitingForNetwork: !details && isDetailsPaused,
    },
    actions: {
      handleRegister,
      handleUnregister,
      isEligible,
      setSelectedEventForRegistration,
      handleConfirmPartnerRegistration,
      clearPartnerInput,
      handleRegisterMembers,
      handleConfirmRegistration,
      handleUnregisterMember,
      handleGuestSignInToRegister,
    },
  };
};

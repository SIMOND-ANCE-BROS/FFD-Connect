import AsyncStorage from "@react-native-async-storage/async-storage";
import NetInfo from "@react-native-community/netinfo";
import {
  QueryClient,
  QueryClientProvider,
  onlineManager,
} from "@tanstack/react-query";
import { AxiosError } from "axios";
import { useOfflineQueueStore } from "../../../../stores/offlineQueue.store";
import { loadQueue } from "../../../../services/offlineQueueStorage";
import { clearTokens } from "../../../../api/tokenStore";
import { QUEUE_MESSAGES } from "../../services/registrationQueue";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import React from "react";
import { Alert } from "react-native";
import { ERROR_MESSAGES } from "../../../../constants/errorMessages";
import { useAuthRepository } from "../../../../features/auth/context/AuthContext";
import { useClubRepository } from "../../../../features/club/context/ClubContext";
import { ClubService } from "../../../../features/club/services/ClubService";
import { createPartialEvent } from "../../../../hooks/__mocks__/types";
import { useCompetitionRepository } from "../../context/CompetitionContext";
import { useCompetitionDetailLogic } from "../useCompetitionDetailLogic";

const mockSyncReminder = jest.fn();
jest.mock("../../../../utils/competitionEveReminder", () => ({
  syncCompetitionEveReminder: (...args: unknown[]) => mockSyncReminder(...args),
}));

// Mock dependencies
jest.mock("../../../../features/auth/context/AuthContext", () => ({
  useAuthRepository: jest.fn(),
  UserRole: { LICENSEE: "LICENSEE", CLUB: "CLUB", GUEST: "GUEST" },
}));

const mockSignInAndReturn = jest.fn();
jest.mock("../../../../navigation/authReturn", () => ({
  useSignInAndReturn: () => mockSignInAndReturn,
}));

jest.mock("../../context/CompetitionContext", () => ({
  useCompetitionRepository: jest.fn(),
}));

jest.mock("../../../../features/club/context/ClubContext", () => ({
  useClubRepository: jest.fn(),
}));

jest.mock("../../../../features/club/services/ClubService", () => ({
  ClubService: {
    getHelloAssoStatus: jest
      .fn()
      .mockResolvedValue({ registrationMode: "MEMBERS_AUTO_CONFIRM" }),
    getMyClubRegistrationMode: jest
      .fn()
      .mockResolvedValue({ registrationMode: "MEMBERS_AUTO_CONFIRM" }),
  },
}));

const mockLogEvent = jest.fn();
jest.mock("../../../../services/analytics", () => ({
  analytics: {
    logEvent: (...args: unknown[]) => mockLogEvent(...args),
  },
}));

jest.spyOn(Alert, "alert");

afterAll(() => {
  // Drain any pending React scheduler setImmediate handles left after
  // renderHook calls. We clear without restoring real timers so any
  // callbacks queued after this point are silently dropped.
  jest.useFakeTimers();
  jest.clearAllTimers();
});

describe("useCompetitionDetailLogic", () => {
  const mockNavigation = { goBack: jest.fn() };
  const mockCompetitionId = "comp-1";

  const mockGetCompetitionDetails = jest.fn();
  const mockGetCompetitionDetailsForUser = jest.fn();
  const mockRegisterForEvent = jest.fn();
  const mockUnregisterFromEvent = jest.fn();
  const mockGetResults = jest.fn();
  const mockGetUserRegistrations = jest.fn();
  const mockGetClubPendingRegistrations = jest.fn();
  const mockRegisterMember = jest.fn();
  const mockConfirmRegistration = jest.fn();
  const mockUnregisterMember = jest.fn();
  const mockGetAuthConfig = jest.fn();
  const mockGetMembers = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();

    (useCompetitionRepository as jest.Mock).mockReturnValue({
      getCompetitionDetails: mockGetCompetitionDetails,
      getCompetitionDetailsForUser: mockGetCompetitionDetailsForUser,
      registerForEvent: mockRegisterForEvent,
      unregisterFromEvent: mockUnregisterFromEvent,
      getResults: mockGetResults,
      getUserRegistrations: mockGetUserRegistrations,
      getClubPendingRegistrations: mockGetClubPendingRegistrations,
      registerMember: mockRegisterMember,
      confirmRegistration: mockConfirmRegistration,
      unregisterMember: mockUnregisterMember,
    });

    // Stable reference to prevent infinite useEffect([auth]) re-runs
    const stableAuth = { getAuthConfig: mockGetAuthConfig };
    (useAuthRepository as jest.Mock).mockReturnValue(stableAuth);

    (useClubRepository as jest.Mock).mockReturnValue({
      getMembers: mockGetMembers,
      checkEligibility: jest.fn(),
    });

    mockGetAuthConfig.mockResolvedValue({
      role: "LICENSEE",
      category: "A",
      ageGroup: "Adulte",
    });

    mockGetCompetitionDetails.mockResolvedValue({
      id: mockCompetitionId,
      name: "Test Competition",
      events: [{ id: "evt-1", name: "Event 1", category: "A" }],
    });

    mockGetCompetitionDetailsForUser.mockResolvedValue({
      id: mockCompetitionId,
      name: "Test Competition",
      events: [{ id: "evt-1", name: "Event 1", category: "A" }],
    });

    mockGetUserRegistrations.mockResolvedValue([]);
    mockGetClubPendingRegistrations.mockResolvedValue([]);
    mockRegisterForEvent.mockResolvedValue({});
    mockUnregisterFromEvent.mockResolvedValue({});
  });

  const createWrapper = () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    return ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
  };

  describe("Events with results (#1399)", () => {
    const renderDated = async (date: string) => {
      mockGetCompetitionDetailsForUser.mockResolvedValue({
        id: mockCompetitionId,
        status: "UPCOMING",
        date,
        events: [{ id: "evt-1" }, { id: "evt-2" }],
      });
      mockGetCompetitionDetails.mockImplementation(() =>
        mockGetCompetitionDetailsForUser(),
      );
      const { result } = await renderHook(
        () =>
          useCompetitionDetailLogic(mockCompetitionId, mockNavigation as never),
        { wrapper: createWrapper() },
      );
      await waitFor(() => expect(result.current.state.loading).toBe(false));
      return result;
    };

    it("keeps only the event ids of a past competition's results", async () => {
      mockGetResults.mockResolvedValue([
        { eventId: "evt-1", details: { participant: "A" } },
        { eventId: "evt-1", details: { participant: "B" } },
      ]);
      const result = await renderDated("2020-10-10");
      await waitFor(() =>
        expect(result.current.state.eventIdsWithResults).toEqual(["evt-1"]),
      );
    });

    it("stays unknown when the results cannot be read", async () => {
      mockGetResults.mockRejectedValue(new Error("offline"));
      const result = await renderDated("2020-10-10");
      await waitFor(() => expect(mockGetResults).toHaveBeenCalled());
      expect(result.current.state.eventIdsWithResults).toBeUndefined();
    });

    it("asks nothing for a competition still ahead", async () => {
      await renderDated("2099-10-10");
      expect(mockGetResults).not.toHaveBeenCalled();
    });
  });

  it.each([
    ["confirmed", [{ eventId: "evt-1", status: "CONFIRMED" }], true],
    ["waiting for the club", [{ eventId: "evt-1", status: "PENDING" }], false],
    ["another competition", [{ eventId: "x", status: "CONFIRMED" }], false],
  ])(
    "syncs the reminder of the day before (#1459): %s",
    async (_name, registrations, isConfirmed) => {
      mockGetUserRegistrations.mockResolvedValue(registrations);
      await renderHook(
        () =>
          useCompetitionDetailLogic(mockCompetitionId, mockNavigation as never),
        { wrapper: createWrapper() },
      );
      await waitFor(() =>
        expect(mockSyncReminder).toHaveBeenLastCalledWith(
          expect.objectContaining({ id: mockCompetitionId }),
          isConfirmed,
        ),
      );
    },
  );

  it("waits for the network when the competition was never read (#1404)", async () => {
    onlineManager.setOnline(false);
    try {
      const { result } = await renderHook(
        () =>
          useCompetitionDetailLogic(mockCompetitionId, mockNavigation as never),
        { wrapper: createWrapper() },
      );
      await waitFor(() =>
        expect(result.current.state.waitingForNetwork).toBe(true),
      );
      await act(() => {
        onlineManager.setOnline(true);
      });
      await waitFor(() => expect(result.current.state.details).toBeDefined());
      expect(result.current.state.waitingForNetwork).toBe(false);
    } finally {
      onlineManager.setOnline(true);
    }
  });

  describe("Initialization", () => {
    it("should load competition details on mount", async () => {
      const { result } = await renderHook(
        () =>
          useCompetitionDetailLogic(mockCompetitionId, mockNavigation as never),
        { wrapper: createWrapper() },
      );

      await waitFor(() => {
        expect(result.current.state.loading).toBe(false);
      });

      expect(result.current.state.details).not.toBeNull();
    });

    it("should handle error loading details", async () => {
      // Stay as GUEST so role never changes and only one query runs (the one that rejects)
      mockGetAuthConfig.mockResolvedValue({ role: "GUEST" });
      mockGetCompetitionDetails.mockRejectedValueOnce(new Error("Failed"));

      const { result } = await renderHook(
        () =>
          useCompetitionDetailLogic(mockCompetitionId, mockNavigation as never),
        { wrapper: createWrapper() },
      );

      await waitFor(() => {
        expect(result.current.state.loading).toBe(false);
        expect(Alert.alert).toHaveBeenCalledWith(
          "Erreur",
          ERROR_MESSAGES.COMPETITION_LOAD_FAILED,
        );
      });
      expect(mockNavigation.goBack).toHaveBeenCalled();
    });
  });

  describe("isEligible", () => {
    it("should return ineligible for GUEST", async () => {
      mockGetAuthConfig.mockResolvedValue({ role: "GUEST" });

      const { result } = await renderHook(
        () =>
          useCompetitionDetailLogic(mockCompetitionId, mockNavigation as never),
        { wrapper: createWrapper() },
      );

      await waitFor(() => expect(result.current.state.loading).toBe(false));

      const eligibility = result.current.actions.isEligible(
        createPartialEvent({ id: "evt-1", category: "A" }),
      );
      expect(eligibility.eligible).toBe(false);
      expect(eligibility.reason).toBe("GUEST");
    });

    it("should return ineligible for wrong category", async () => {
      mockGetAuthConfig.mockResolvedValue({ role: "LICENSEE", category: "B" });

      const { result } = await renderHook(
        () =>
          useCompetitionDetailLogic(mockCompetitionId, mockNavigation as never),
        { wrapper: createWrapper() },
      );

      await waitFor(() => expect(result.current.state.loading).toBe(false));

      await waitFor(() => {
        const eligibility = result.current.actions.isEligible(
          createPartialEvent({ id: "evt-1", category: "A" }),
        );
        expect(eligibility.eligible).toBe(false);
        expect(eligibility.reason).toBe("WRONG_CATEGORY");
      });
    });

    it("should return eligible for matching category", async () => {
      // Use default beforeEach mock: { role: 'LICENSEE', category: 'A', ageGroup: 'Adulte' }

      const { result } = await renderHook(
        () =>
          useCompetitionDetailLogic(mockCompetitionId, mockNavigation as never),
        { wrapper: createWrapper() },
      );

      await waitFor(() => expect(result.current.state.loading).toBe(false));

      await waitFor(() => {
        const eligibility = result.current.actions.isEligible(
          createPartialEvent({ id: "evt-1", category: "A" }),
        );
        expect(eligibility.eligible).toBe(true);
      });
    });

    it("tolerates legacy and canonical age-class spellings", async () => {
      // Default profile ageGroup is « Adulte ».
      const { result } = await renderHook(
        () =>
          useCompetitionDetailLogic(mockCompetitionId, mockNavigation as never),
        { wrapper: createWrapper() },
      );

      await waitFor(() => expect(result.current.state.loading).toBe(false));

      await waitFor(() => {
        expect(
          result.current.actions.isEligible(
            createPartialEvent({
              id: "evt-1",
              category: "A",
              ageGroup: "Adult",
            }),
          ).eligible,
        ).toBe(true);
      });
      const senior = result.current.actions.isEligible(
        createPartialEvent({
          id: "evt-2",
          category: "A",
          ageGroup: "Senior II",
        }),
      );
      expect(senior.eligible).toBe(false);
      expect(senior.reason).toBe("WRONG_AGE_GROUP");
      expect(
        result.current.actions.isEligible(
          createPartialEvent({
            id: "evt-3",
            category: "A",
            ageGroup: "Espoir",
          }),
        ).eligible,
      ).toBe(true);
    });

    it("uses the per-discipline levels from /users/me (Ten Dance needs both)", async () => {
      mockGetAuthConfig.mockResolvedValue({
        role: "LICENSEE",
        category: "Latin",
        ageGroup: "Adulte",
      });
      const getProfile = jest.fn().mockResolvedValue({
        category: "Latin",
        ageGroup: "Adulte",
        competitionLevelLatin: "Avancé",
        competitionLevelStandard: null,
      });
      const auth = { getAuthConfig: mockGetAuthConfig, getProfile };
      (useAuthRepository as jest.Mock).mockReturnValue(auth);

      const { result } = await renderHook(
        () =>
          useCompetitionDetailLogic(mockCompetitionId, mockNavigation as never),
        { wrapper: createWrapper() },
      );

      await waitFor(() => expect(getProfile).toHaveBeenCalled());
      await waitFor(() => {
        expect(
          result.current.actions.isEligible(
            createPartialEvent({ id: "evt-1", category: "Latin" }),
          ).eligible,
        ).toBe(true);
      });
      expect(
        result.current.actions.isEligible(
          createPartialEvent({ id: "evt-2", category: "Ten Dance" }),
        ),
      ).toEqual({ eligible: false, reason: "WRONG_CATEGORY" });

      getProfile.mockResolvedValue({
        category: "Latin",
        ageGroup: "Adulte",
        competitionLevelLatin: "Avancé",
        competitionLevelStandard: "Débutant",
      });
      const second = await renderHook(
        () =>
          useCompetitionDetailLogic(mockCompetitionId, mockNavigation as never),
        { wrapper: createWrapper() },
      );
      await waitFor(() => {
        expect(
          second.result.current.actions.isEligible(
            createPartialEvent({ id: "evt-2", category: "Ten Dance" }),
          ).eligible,
        ).toBe(true);
      });
    });
  });

  describe("handleRegister", () => {
    it.each([
      ["LICENSEE", "SOLO"],
      ["LICENSEE", "COUPLE"],
      ["CLUB", "SOLO"],
    ])(
      "logs registration_start once for a %s on a %s event",
      async (role, eventType) => {
        mockGetAuthConfig.mockResolvedValue({
          role,
          category: "A",
          ageGroup: "Adulte",
        });
        const { result } = await renderHook(
          () =>
            useCompetitionDetailLogic(
              mockCompetitionId,
              mockNavigation as never,
            ),
          { wrapper: createWrapper() },
        );

        await waitFor(() => expect(result.current.state.loading).toBe(false));
        await waitFor(() => expect(result.current.state.userRole).toBe(role));
        expect(mockLogEvent).not.toHaveBeenCalled();

        await act(async () => {
          // eslint-disable-next-line @typescript-eslint/await-thenable
          await result.current.actions.handleRegister(
            createPartialEvent({ id: "evt-1", eventType } as never),
          );
        });

        expect(mockLogEvent).toHaveBeenCalledTimes(1);
        expect(mockLogEvent).toHaveBeenCalledWith("registration_start", {
          competition_id: "comp-1",
          event_id: "evt-1",
        });
      },
    );

    it("registers a couple with the partner name, bound to the identity of the confirm tap (#902)", async () => {
      const { result } = await renderHook(
        () =>
          useCompetitionDetailLogic(mockCompetitionId, mockNavigation as never),
        { wrapper: createWrapper() },
      );
      await waitFor(() => expect(result.current.state.loading).toBe(false));

      await act(async () => {
        // eslint-disable-next-line @typescript-eslint/await-thenable
        await result.current.actions.handleRegister(
          createPartialEvent({ id: "evt-1", eventType: "COUPLE" } as never),
        );
      });
      await act(async () => {
        // eslint-disable-next-line @typescript-eslint/await-thenable
        await result.current.actions.handleConfirmPartnerRegistration(
          "  Jean  ",
        );
      });

      expect(mockRegisterForEvent).toHaveBeenCalledWith(
        "comp-1",
        "evt-1",
        "Jean",
        expect.any(Number),
      );
    });

    it("should register for an event", async () => {
      const { result } = await renderHook(
        () =>
          useCompetitionDetailLogic(mockCompetitionId, mockNavigation as never),
        { wrapper: createWrapper() },
      );

      await waitFor(() => expect(result.current.state.loading).toBe(false));

      await act(async () => {
        // eslint-disable-next-line @typescript-eslint/await-thenable
        await result.current.actions.handleRegister(
          createPartialEvent({ id: "evt-1", eventType: "SOLO" } as never),
        );
      });

      expect(mockRegisterForEvent).toHaveBeenCalledWith(
        "comp-1",
        "evt-1",
        undefined,
        // The identity recorded at the tap, for the request config (#902).
        expect.any(Number),
      );
      expect(Alert.alert).toHaveBeenCalledWith(
        "Succès",
        "Inscription confirmée",
      );
    });

    it.each([
      ["CONFIRMED", "Succès", "Inscription confirmée"],
      [
        "PENDING",
        "Demande envoyée",
        "Votre club doit valider votre inscription.",
      ],
    ])(
      "shows the alert matching a %s registration",
      async (status, title, message) => {
        mockRegisterForEvent.mockResolvedValueOnce(status);

        const { result } = await renderHook(
          () =>
            useCompetitionDetailLogic(
              mockCompetitionId,
              mockNavigation as never,
            ),
          { wrapper: createWrapper() },
        );

        await waitFor(() => expect(result.current.state.loading).toBe(false));

        await act(async () => {
          // eslint-disable-next-line @typescript-eslint/await-thenable
          await result.current.actions.handleRegister(
            createPartialEvent({ id: "evt-1", eventType: "SOLO" } as never),
          );
        });

        expect(Alert.alert).toHaveBeenCalledWith(title, message);
        expect(Alert.alert).toHaveBeenCalledTimes(1);
      },
    );

    it("should handle registration error", async () => {
      mockRegisterForEvent.mockRejectedValueOnce(new Error("Failed"));

      const { result } = await renderHook(
        () =>
          useCompetitionDetailLogic(mockCompetitionId, mockNavigation as never),
        { wrapper: createWrapper() },
      );

      await waitFor(() => expect(result.current.state.loading).toBe(false));

      await act(async () => {
        // eslint-disable-next-line @typescript-eslint/await-thenable
        await result.current.actions.handleRegister(
          createPartialEvent({ id: "evt-1", eventType: "SOLO" } as never),
        );
      });

      expect(Alert.alert).toHaveBeenCalledWith(
        "Erreur",
        "L'inscription a échoué",
      );
    });
  });

  describe("handleUnregister", () => {
    it("should unregister from an event", async () => {
      const { result } = await renderHook(
        () =>
          useCompetitionDetailLogic(mockCompetitionId, mockNavigation as never),
        { wrapper: createWrapper() },
      );

      await waitFor(() => expect(result.current.state.loading).toBe(false));

      await act(async () => {
        // eslint-disable-next-line @typescript-eslint/await-thenable
        await result.current.actions.handleUnregister(
          createPartialEvent({ id: "evt-1" }),
        );
      });

      expect(mockUnregisterFromEvent).toHaveBeenCalledWith(
        "comp-1",
        "evt-1",
        expect.any(Number),
      );
      expect(Alert.alert).toHaveBeenCalledWith(
        "Succès",
        "Désinscription confirmée",
      );
    });

    it("shows the event as not registered once the server keeps it CANCELLED (#549)", async () => {
      mockGetUserRegistrations.mockResolvedValue([
        { eventId: "evt-1", status: "CONFIRMED" },
      ]);
      const { result } = await renderHook(
        () =>
          useCompetitionDetailLogic(mockCompetitionId, mockNavigation as never),
        { wrapper: createWrapper() },
      );
      await waitFor(() =>
        expect(result.current.state.myRegistrations).toEqual(["evt-1"]),
      );

      // The unregister keeps the row as history: the refetch returns it
      // CANCELLED, which must not bring « Désinscrire » back.
      mockGetUserRegistrations.mockResolvedValue([
        { eventId: "evt-1", status: "CANCELLED" },
      ]);
      await act(async () => {
        // eslint-disable-next-line @typescript-eslint/await-thenable
        await result.current.actions.handleUnregister(
          createPartialEvent({ id: "evt-1" }),
        );
      });

      await waitFor(() =>
        expect(mockGetUserRegistrations).toHaveBeenCalledTimes(2),
      );
      await waitFor(() =>
        expect(result.current.state.myRegistrations).toEqual([]),
      );
    });
  });

  describe("offline queue (#416)", () => {
    const soloEvent = () =>
      createPartialEvent({ id: "evt-1", eventType: "SOLO" } as never);

    beforeEach(async () => {
      await AsyncStorage.clear();
      useOfflineQueueStore.getState().setItems([]);
      (NetInfo.fetch as jest.Mock).mockResolvedValue({ isConnected: true });
    });

    const setup = async () => {
      const hook = await renderHook(
        () =>
          useCompetitionDetailLogic(mockCompetitionId, mockNavigation as never),
        { wrapper: createWrapper() },
      );
      await waitFor(() =>
        expect(hook.result.current.state.loading).toBe(false),
      );
      return hook;
    };

    it("queues a register while offline and shows it as pending", async () => {
      (NetInfo.fetch as jest.Mock).mockResolvedValue({ isConnected: false });
      const { result } = await setup();

      await act(async () => {
        // eslint-disable-next-line @typescript-eslint/await-thenable
        await result.current.actions.handleRegister(soloEvent());
      });

      expect(mockRegisterForEvent).not.toHaveBeenCalled();
      expect(Alert.alert).toHaveBeenCalledWith(
        QUEUE_MESSAGES.QUEUED_TITLE,
        QUEUE_MESSAGES.QUEUED_REGISTER,
      );
      await waitFor(() =>
        expect(result.current.state.pendingRegistrationActions).toEqual({
          "evt-1": "register",
        }),
      );
      expect(result.current.state.myRegistrations).toContain("evt-1");
    });

    it.each([
      ["online", true],
      ["offline", false],
    ])(
      "%s: an identity change between the tap and the send neither sends nor queues it (#902)",
      async (_label, isConnected) => {
        const { result } = await setup();
        (NetInfo.fetch as jest.Mock).mockImplementationOnce(async () => {
          // A logout (or either end of a support access) lands while the
          // action awaits the connectivity check.
          await clearTokens();
          return { isConnected };
        });

        await act(async () => {
          // eslint-disable-next-line @typescript-eslint/await-thenable
          await result.current.actions.handleRegister(soloEvent());
        });

        expect(mockRegisterForEvent).not.toHaveBeenCalled();
        expect(await loadQueue()).toEqual([]);
        // The screen belongs to the previous session: nothing is said.
        expect(Alert.alert).not.toHaveBeenCalled();
      },
    );

    it("names the queued action for the reconnection recap (#859)", async () => {
      (NetInfo.fetch as jest.Mock).mockResolvedValue({ isConnected: false });
      mockGetCompetitionDetailsForUser.mockResolvedValue({
        id: mockCompetitionId,
        title: "Open de Lyon",
        events: [
          {
            id: "evt-1",
            category: "Latin",
            ageGroup: "Adultes",
            level: "C",
            eventType: "SOLO",
          },
        ],
      });
      const { result } = await setup();

      await act(async () => {
        // eslint-disable-next-line @typescript-eslint/await-thenable
        await result.current.actions.handleRegister(soloEvent());
      });

      const [queued] = await loadQueue();
      expect(queued.meta).toMatchObject({
        competitionTitle: "Open de Lyon",
        eventLabel: "Latines Adultes C",
      });
    });

    describe("when React Query's onlineManager is offline (#285)", () => {
      // queryClient.tsx wires onlineManager to NetInfo: in airplane mode a
      // default (networkMode "online") mutation is paused and its mutationFn —
      // the one that enqueues to the persisted offline queue — never runs.
      beforeEach(() => {
        onlineManager.setOnline(false);
        (NetInfo.fetch as jest.Mock).mockResolvedValue({ isConnected: false });
      });
      // Back online resumes the paused queries of the still-mounted hook: let
      // their re-renders settle inside act before the cleanup unmounts it.
      afterEach(async () => {
        await act(async () => {
          onlineManager.setOnline(true);
        });
      });

      it("still queues a register instead of pausing the mutation", async () => {
        const { result } = await setup();

        await act(async () => {
          // eslint-disable-next-line @typescript-eslint/await-thenable
          await result.current.actions.handleRegister(soloEvent());
        });

        await waitFor(() =>
          expect(Alert.alert).toHaveBeenCalledWith(
            QUEUE_MESSAGES.QUEUED_TITLE,
            QUEUE_MESSAGES.QUEUED_REGISTER,
          ),
        );
        expect(useOfflineQueueStore.getState().items).toHaveLength(1);
        expect(mockRegisterForEvent).not.toHaveBeenCalled();
      });

      it("does not fire a direct-send « Succès » when the network comes back", async () => {
        const { result } = await setup();

        await act(async () => {
          // eslint-disable-next-line @typescript-eslint/await-thenable
          await result.current.actions.handleRegister(soloEvent());
        });
        await waitFor(() =>
          expect(Alert.alert).toHaveBeenCalledWith(
            QUEUE_MESSAGES.QUEUED_TITLE,
            QUEUE_MESSAGES.QUEUED_REGISTER,
          ),
        );

        // Reconnection: a paused mutation would resume here and send directly.
        (NetInfo.fetch as jest.Mock).mockResolvedValue({ isConnected: true });
        await act(async () => {
          onlineManager.setOnline(true);
          await Promise.resolve();
        });

        // Only the queue replay (OfflineQueueRunner) may announce the result.
        expect(mockRegisterForEvent).not.toHaveBeenCalled();
        expect(Alert.alert).not.toHaveBeenCalledWith(
          "Succès",
          expect.anything(),
        );
        expect(Alert.alert).toHaveBeenCalledTimes(1);
      });

      it("still queues an unregister instead of pausing the mutation", async () => {
        mockGetUserRegistrations.mockResolvedValue([{ eventId: "evt-1" }]);
        const { result } = await setup();

        await act(async () => {
          // eslint-disable-next-line @typescript-eslint/await-thenable
          await result.current.actions.handleUnregister(soloEvent());
        });

        await waitFor(() =>
          expect(Alert.alert).toHaveBeenCalledWith(
            QUEUE_MESSAGES.QUEUED_TITLE,
            QUEUE_MESSAGES.QUEUED_UNREGISTER,
          ),
        );
        expect(useOfflineQueueStore.getState().items).toHaveLength(1);
        expect(mockUnregisterFromEvent).not.toHaveBeenCalled();
      });
    });

    it("says why the server refuses a registration", async () => {
      const refused = new AxiosError("Request failed", "ERR_BAD_REQUEST");
      refused.response = {
        status: 400,
        data: { message: "Les inscriptions sont closes." },
      } as AxiosError["response"];
      mockRegisterForEvent.mockRejectedValueOnce(refused);
      const { result } = await setup();

      await act(async () => {
        // eslint-disable-next-line @typescript-eslint/await-thenable
        await result.current.actions.handleRegister(soloEvent());
      });

      await waitFor(() =>
        expect(Alert.alert).toHaveBeenCalledWith(
          "Erreur",
          "Les inscriptions sont closes.",
        ),
      );
    });

    it("says why the server refuses a withdrawal", async () => {
      const refused = new AxiosError("Request failed", "ERR_BAD_REQUEST");
      refused.response = {
        status: 409,
        data: { message: "Trop tard pour se retirer." },
      } as AxiosError["response"];
      mockUnregisterFromEvent.mockRejectedValueOnce(refused);
      const { result } = await setup();

      await act(async () => {
        // eslint-disable-next-line @typescript-eslint/await-thenable
        await result.current.actions.handleUnregister(soloEvent());
      });

      await waitFor(() =>
        expect(Alert.alert).toHaveBeenCalledWith(
          "Erreur",
          "Trop tard pour se retirer.",
        ),
      );
    });

    it("queues on a network error instead of failing", async () => {
      mockRegisterForEvent.mockRejectedValueOnce(
        new AxiosError("Network Error", "ERR_NETWORK"),
      );
      const { result } = await setup();

      await act(async () => {
        // eslint-disable-next-line @typescript-eslint/await-thenable
        await result.current.actions.handleRegister(soloEvent());
      });

      expect(mockRegisterForEvent).toHaveBeenCalledTimes(1);
      expect(Alert.alert).not.toHaveBeenCalledWith(
        "Erreur",
        ERROR_MESSAGES.REGISTRATION_FAILED,
      );
      await waitFor(() =>
        expect(result.current.state.pendingRegistrationActions).toEqual({
          "evt-1": "register",
        }),
      );
    });

    it("collapses register + unregister into a no-op", async () => {
      (NetInfo.fetch as jest.Mock).mockResolvedValue({ isConnected: false });
      const { result } = await setup();

      await act(async () => {
        // eslint-disable-next-line @typescript-eslint/await-thenable
        await result.current.actions.handleRegister(soloEvent());
      });
      await waitFor(() =>
        expect(result.current.state.myRegistrations).toContain("evt-1"),
      );
      await act(async () => {
        // eslint-disable-next-line @typescript-eslint/await-thenable
        await result.current.actions.handleUnregister(soloEvent());
      });

      expect(Alert.alert).toHaveBeenCalledWith(
        QUEUE_MESSAGES.COLLAPSED_TITLE,
        QUEUE_MESSAGES.COLLAPSED,
      );
      await waitFor(() =>
        expect(result.current.state.pendingRegistrationActions).toEqual({}),
      );
      expect(result.current.state.myRegistrations).not.toContain("evt-1");
      expect(mockUnregisterFromEvent).not.toHaveBeenCalled();
    });

    it("shows a pending unregister and rolls back when the replay is rejected", async () => {
      mockGetUserRegistrations.mockResolvedValue([{ eventId: "evt-1" }]);
      (NetInfo.fetch as jest.Mock).mockResolvedValue({ isConnected: false });
      const { result } = await setup();
      await waitFor(() =>
        expect(result.current.state.myRegistrations).toEqual(["evt-1"]),
      );

      await act(async () => {
        // eslint-disable-next-line @typescript-eslint/await-thenable
        await result.current.actions.handleUnregister(soloEvent());
      });

      expect(Alert.alert).toHaveBeenCalledWith(
        QUEUE_MESSAGES.QUEUED_TITLE,
        QUEUE_MESSAGES.QUEUED_UNREGISTER,
      );
      await waitFor(() =>
        expect(result.current.state.myRegistrations).toEqual([]),
      );

      // Engine drops the entry after a rejected replay → overlay disappears.
      await act(async () => {
        useOfflineQueueStore.getState().setItems([]);
        await Promise.resolve();
      });
      await waitFor(() =>
        expect(result.current.state.myRegistrations).toEqual(["evt-1"]),
      );
    });

    it("says an action is already pending instead of enqueuing it twice", async () => {
      (NetInfo.fetch as jest.Mock).mockResolvedValue({ isConnected: false });
      const { result } = await setup();

      await act(async () => {
        // eslint-disable-next-line @typescript-eslint/await-thenable
        await result.current.actions.handleRegister(soloEvent());
      });
      await act(async () => {
        // eslint-disable-next-line @typescript-eslint/await-thenable
        await result.current.actions.handleRegister(soloEvent());
      });

      expect(Alert.alert).toHaveBeenCalledWith(
        QUEUE_MESSAGES.QUEUED_TITLE,
        QUEUE_MESSAGES.DUPLICATE,
      );
      expect(useOfflineQueueStore.getState().items).toHaveLength(1);
    });

    it("refuses an offline register after the deadline", async () => {
      mockGetCompetitionDetailsForUser.mockResolvedValue({
        id: mockCompetitionId,
        registrationDeadline: new Date(Date.now() - 86_400_000).toISOString(),
        events: [{ id: "evt-1", category: "A" }],
      });
      (NetInfo.fetch as jest.Mock).mockResolvedValue({ isConnected: false });
      const { result } = await setup();
      await waitFor(() =>
        expect(result.current.state.details?.registrationDeadline).toBeTruthy(),
      );

      await act(async () => {
        // eslint-disable-next-line @typescript-eslint/await-thenable
        await result.current.actions.handleRegister(soloEvent());
      });

      expect(Alert.alert).toHaveBeenCalledWith(
        QUEUE_MESSAGES.DEADLINE_TITLE,
        QUEUE_MESSAGES.DEADLINE_PASSED,
      );
      expect(useOfflineQueueStore.getState().items).toHaveLength(0);
    });
  });

  describe("Organizer Flow", () => {
    it("should load club members for CLUB", async () => {
      mockGetAuthConfig.mockResolvedValue({ role: "CLUB" });
      mockGetMembers.mockResolvedValue([{ id: "m1", firstName: "Member 1" }]);

      const { result } = await renderHook(
        () =>
          useCompetitionDetailLogic(mockCompetitionId, mockNavigation as never),
        { wrapper: createWrapper() },
      );

      await waitFor(() => expect(result.current.state.loading).toBe(false));

      expect(mockGetMembers).toHaveBeenCalled();
      expect(result.current.state.clubMembers).toHaveLength(1);
    });

    it("reads the club's mode from its own route, not the HelloAsso status (#665)", async () => {
      mockGetAuthConfig.mockResolvedValue({ role: "CLUB" });

      const { result } = await renderHook(
        () =>
          useCompetitionDetailLogic(mockCompetitionId, mockNavigation as never),
        { wrapper: createWrapper() },
      );

      await waitFor(() => expect(result.current.state.loading).toBe(false));

      expect(ClubService.getMyClubRegistrationMode).toHaveBeenCalled();
      expect(ClubService.getHelloAssoStatus).not.toHaveBeenCalled();
    });

    it("should set selected event for registration for CLUB", async () => {
      mockGetAuthConfig.mockResolvedValue({ role: "CLUB" });

      const { result } = await renderHook(
        () =>
          useCompetitionDetailLogic(mockCompetitionId, mockNavigation as never),
        { wrapper: createWrapper() },
      );

      await waitFor(() => expect(result.current.state.loading).toBe(false));

      await act(async () => {
        // eslint-disable-next-line @typescript-eslint/await-thenable
        await result.current.actions.handleRegister(
          createPartialEvent({ id: "evt-1" }),
        );
      });

      expect(mockRegisterForEvent).not.toHaveBeenCalled();
      expect(result.current.state.selectedEventForRegistration?.id).toBe(
        "evt-1",
      );
    });
  });

  describe("Guest sign-in (#20)", () => {
    it("signs the guest in and comes back to this competition", async () => {
      mockGetAuthConfig.mockResolvedValue({ role: "GUEST" });

      const { result } = await renderHook(
        () =>
          useCompetitionDetailLogic(mockCompetitionId, mockNavigation as never),
        { wrapper: createWrapper() },
      );
      await waitFor(() => expect(result.current.state.loading).toBe(false));
      expect(result.current.state.isGuest).toBe(true);

      await act(async () => {
        result.current.actions.handleGuestSignInToRegister();
        await Promise.resolve();
      });

      expect(mockSignInAndReturn).toHaveBeenCalledWith({
        screen: "CompetitionDetail",
        params: { competitionId: mockCompetitionId },
      });
    });
  });
});

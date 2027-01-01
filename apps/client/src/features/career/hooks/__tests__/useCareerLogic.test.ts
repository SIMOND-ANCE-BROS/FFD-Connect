import { act, renderHook, waitFor } from "@testing-library/react-native";
import * as AuthContext from "../../../auth/context/AuthContext";
import { BackendService } from "../../../../services/BackendService";
import { refreshSession } from "../../../../api/sessionRefresh";
import { HttpError } from "../../../../utils/httpInterceptor";
import { isSameSession } from "../../../../utils/sessionGeneration";
import { syncCompetitionEveReminders } from "../../../../utils/competitionEveReminder";
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { queryKeys } from "../../../../services/queryKeys";
import { useCareerLogic } from "../useCareerLogic";

let client = new QueryClient();
const renderCareer = () =>
  renderHook(() => useCareerLogic(), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children),
  });

jest.mock("../../../../utils/competitionEveReminder", () => ({
  syncCompetitionEveReminders: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../../../../api/sessionRefresh", () => ({
  refreshSession: jest.fn(),
}));

jest.mock("../../../../utils/sessionGeneration", () => ({
  ...jest.requireActual("../../../../utils/sessionGeneration"),
  isSameSession: jest.fn(() => true),
}));

jest.mock("../../../auth/context/AuthContext", () => ({
  useAuthRepository: jest.fn(),
}));

jest.mock("../../../../services/BackendService", () => ({
  BackendService: {
    getMyCareer: jest.fn(),
  },
}));

const mockWithErrorHandling = jest.fn(async (fn: () => Promise<void>) => {
  await fn();
});

jest.mock("../../../../hooks/useErrorHandler", () => ({
  useErrorHandler: () => ({ withErrorHandling: mockWithErrorHandling }),
}));

const mockGetMyCareer = BackendService.getMyCareer as jest.MockedFunction<
  typeof BackendService.getMyCareer
>;

const mockCareerData = {
  partnerships: [
    { id: "p1", partner: { firstName: "Léa", lastName: "Martin" } } as never,
  ],
  registrations: [{ id: "r1", partnerName: "Léa Martin" } as never],
  results: [{ id: "res1", participantLabel: "Tom / Léa Martin" } as never],
};

describe("useCareerLogic", () => {
  const mockAuth = {
    getAuthConfig: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    client = new QueryClient();
    mockWithErrorHandling.mockImplementation(
      async (fn: () => Promise<void>) => {
        await fn();
      },
    );
    (AuthContext.useAuthRepository as jest.Mock).mockReturnValue(mockAuth);
  });

  describe("reminders the day before (#1459)", () => {
    beforeEach(() => {
      mockAuth.getAuthConfig.mockResolvedValue({
        authToken: "token",
        isLoggedIn: true,
      });
    });

    it("follow the registrations just read", async () => {
      mockGetMyCareer.mockResolvedValue(mockCareerData);
      const { result } = await renderCareer();
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(syncCompetitionEveReminders).toHaveBeenLastCalledWith(
        mockCareerData.registrations,
      );
    });

    it("stay as they are when the career cannot be read", async () => {
      mockWithErrorHandling.mockImplementation(
        async (fn: () => Promise<void>) => {
          await fn().catch(() => {});
        },
      );
      mockGetMyCareer.mockRejectedValue(new Error("offline"));
      const { result } = await renderCareer();
      await waitFor(() => expect(result.current.loadError).toBe(true));
      expect(syncCompetitionEveReminders).not.toHaveBeenCalled();
    });
  });

  describe("when not authenticated", () => {
    it("clears data and stops loading when authToken is missing", async () => {
      mockAuth.getAuthConfig.mockResolvedValue({
        authToken: null,
        isLoggedIn: false,
      });

      const { result } = await renderCareer();

      await waitFor(() => expect(result.current.loading).toBe(false));

      expect(result.current.partnerships).toEqual([]);
      expect(result.current.registrations).toEqual([]);
      expect(result.current.results).toEqual([]);
      expect(mockGetMyCareer).not.toHaveBeenCalled();
    });

    it("clears data and stops loading when isLoggedIn is false", async () => {
      mockAuth.getAuthConfig.mockResolvedValue({
        authToken: "token",
        isLoggedIn: false,
      });

      const { result } = await renderCareer();

      await waitFor(() => expect(result.current.loading).toBe(false));

      expect(result.current.partnerships).toEqual([]);
      expect(mockGetMyCareer).not.toHaveBeenCalled();
    });
  });

  describe("when authenticated", () => {
    beforeEach(() => {
      mockAuth.getAuthConfig.mockResolvedValue({
        authToken: "token-abc",
        isLoggedIn: true,
      });
    });

    it("loads career data and updates state", async () => {
      mockGetMyCareer.mockResolvedValue(mockCareerData);

      const { result } = await renderCareer();

      await waitFor(() => expect(result.current.loading).toBe(false));

      expect(mockGetMyCareer).toHaveBeenCalledWith("token-abc");
      expect(result.current.partnerships).toEqual(mockCareerData.partnerships);
      expect(result.current.registrations).toEqual(
        mockCareerData.registrations,
      );
      expect(result.current.results).toEqual(mockCareerData.results);
    });

    it("sets loading to false after fetch completes", async () => {
      mockGetMyCareer.mockResolvedValue(mockCareerData);

      const { result } = await renderCareer();

      await waitFor(() => expect(result.current.loading).toBe(false));
    });

    it("re-fetches data when refresh is called", async () => {
      mockGetMyCareer.mockResolvedValue(mockCareerData);

      const { result } = await renderCareer();
      await waitFor(() => expect(result.current.loading).toBe(false));

      const callsBefore = mockGetMyCareer.mock.calls.length;

      await act(async () => {
        await result.current.refresh();
      });

      expect(mockGetMyCareer.mock.calls.length).toBe(callsBefore + 1);
    });

    it("never flags the first load as a pull-to-refresh", async () => {
      mockGetMyCareer.mockResolvedValue(mockCareerData);

      const { result } = await renderCareer();

      // First load: the screen's own loader, not the RefreshControl spinner.
      expect(result.current.refreshing).toBe(false);
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(result.current.refreshing).toBe(false);
    });

    it("flags refreshing only while a pull-to-refresh is in flight", async () => {
      mockGetMyCareer.mockResolvedValue(mockCareerData);
      const { result } = await renderCareer();
      await waitFor(() => expect(result.current.loading).toBe(false));

      let resolveFetch: (v: typeof mockCareerData) => void = () => {};
      mockGetMyCareer.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFetch = resolve;
          }),
      );

      let pending: Promise<void> = Promise.resolve();
      await act(async () => {
        pending = result.current.refresh();
      });
      await waitFor(() => expect(result.current.refreshing).toBe(true));

      await act(async () => {
        resolveFetch(mockCareerData);
        await pending;
      });
      expect(result.current.refreshing).toBe(false);
    });
  });

  describe("first load vs pull-to-refresh", () => {
    const emptyCareer = { partnerships: [], registrations: [], results: [] };

    beforeEach(() => {
      mockAuth.getAuthConfig.mockResolvedValue({
        authToken: "token-abc",
        isLoggedIn: true,
      });
    });

    it("flags only the very first load as isFirstLoad", async () => {
      let resolveFetch: (v: typeof emptyCareer) => void = () => {};
      mockGetMyCareer.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFetch = resolve;
          }),
      );
      const { result } = await renderCareer();
      await waitFor(() => expect(mockGetMyCareer).toHaveBeenCalled());
      expect(result.current.isFirstLoad).toBe(true);

      await act(async () => {
        resolveFetch(emptyCareer);
      });
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(result.current.isFirstLoad).toBe(false);
    });

    it("never flags a pull-to-refresh on an empty career as isFirstLoad", async () => {
      mockGetMyCareer.mockResolvedValue(emptyCareer);
      const { result } = await renderCareer();
      await waitFor(() => expect(result.current.loading).toBe(false));

      let resolveFetch: (v: typeof emptyCareer) => void = () => {};
      mockGetMyCareer.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFetch = resolve;
          }),
      );
      let pending: Promise<void> = Promise.resolve();
      await act(async () => {
        pending = result.current.refresh();
      });
      await waitFor(() => expect(result.current.loading).toBe(true));
      expect(result.current.refreshing).toBe(true);
      expect(result.current.isFirstLoad).toBe(false);

      await act(async () => {
        resolveFetch(emptyCareer);
        await pending;
      });
      expect(result.current.isFirstLoad).toBe(false);
    });
  });

  describe("when fetch fails", () => {
    it("stops loading even when withErrorHandling swallows the error", async () => {
      mockAuth.getAuthConfig.mockResolvedValue({
        authToken: "token-abc",
        isLoggedIn: true,
      });
      mockWithErrorHandling.mockImplementation(async () => {
        // error swallowed — data never set
      });

      const { result } = await renderCareer();

      await waitFor(() => expect(result.current.loading).toBe(false));

      expect(result.current.partnerships).toEqual([]);
      expect(result.current.loadError).toBe(true);
    });

    describe("with an expired access token", () => {
      const swallow = async (fn: () => Promise<void>) => {
        await fn().catch(() => {});
      };

      beforeEach(() => {
        mockAuth.getAuthConfig.mockResolvedValue({
          authToken: "expired",
          isLoggedIn: true,
        });
        mockWithErrorHandling.mockImplementation(swallow);
        mockGetMyCareer.mockReset();
        mockGetMyCareer.mockRejectedValueOnce(
          new HttpError(401, "Unauthorized"),
        );
        mockGetMyCareer.mockResolvedValue(mockCareerData);
        (isSameSession as jest.Mock).mockReturnValue(true);
      });

      it("refreshes the session once and loads the career", async () => {
        (refreshSession as jest.Mock).mockResolvedValue("fresh");
        const { result } = await renderCareer();
        await waitFor(() => expect(result.current.loading).toBe(false));

        expect(mockGetMyCareer.mock.calls).toEqual([["expired"], ["fresh"]]);
        expect(result.current.loadError).toBe(false);
        expect(result.current.results).toEqual(mockCareerData.results);
      });

      it.each([
        ["the refresh fails", null, true],
        ["the identity changed meanwhile", "other-account", false],
      ])("does not read again when %s", async (_, token, sameSession) => {
        (refreshSession as jest.Mock).mockResolvedValue(token);
        (isSameSession as jest.Mock).mockReturnValue(sameSession);
        const { result } = await renderCareer();
        await waitFor(() => expect(result.current.loading).toBe(false));

        expect(mockGetMyCareer).toHaveBeenCalledTimes(1);
        expect(result.current.loadError).toBe(true);
      });
    });

    it("ignores an older load that fails after a newer one succeeded", async () => {
      mockAuth.getAuthConfig.mockResolvedValue({
        authToken: "token-abc",
        isLoggedIn: true,
      });
      mockWithErrorHandling.mockImplementation(async (fn) => {
        await fn().catch(() => {});
      });
      let failFirst: (e: Error) => void = () => {};
      mockGetMyCareer.mockReset();
      mockGetMyCareer.mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            failFirst = reject;
          }),
      );
      mockGetMyCareer.mockResolvedValue(mockCareerData);
      const { result } = await renderCareer();
      await waitFor(() => expect(mockGetMyCareer).toHaveBeenCalledTimes(1));

      await act(async () => {
        await result.current.refresh();
      });
      await act(async () => {
        failFirst(new Error("timeout"));
      });

      expect(result.current.loadError).toBe(false);
      expect(result.current.results).toEqual(mockCareerData.results);
    });

    it("clears the error once a later load succeeds", async () => {
      mockAuth.getAuthConfig.mockResolvedValue({
        authToken: "token-abc",
        isLoggedIn: true,
      });
      mockGetMyCareer.mockResolvedValue(mockCareerData);
      mockWithErrorHandling.mockImplementationOnce(async () => {});
      const { result } = await renderCareer();
      await waitFor(() => expect(result.current.loadError).toBe(true));

      await act(async () => {
        await result.current.refresh();
      });

      expect(result.current.loadError).toBe(false);
      expect(result.current.results).toEqual(mockCareerData.results);
    });
  });

  describe("the copy kept on the phone (#1542)", () => {
    const KEY = queryKeys.savedCareer.me("self");
    const HOUR = 60 * 60 * 1000;

    beforeEach(() => {
      (isSameSession as jest.Mock).mockReturnValue(true);
      mockGetMyCareer.mockReset();
      mockAuth.getAuthConfig.mockResolvedValue({
        authToken: "token",
        isLoggedIn: true,
      });
      mockWithErrorHandling.mockImplementation(async (fn) => {
        await fn().catch(() => {});
      });
    });
    afterEach(() => client.clear());

    const openOffline = async (ageMs: number) => {
      client.setQueryData(
        KEY,
        { registrations: [{ id: "r1" }], results: [{ id: "res1" }] },
        { updatedAt: Date.now() - ageMs },
      );
      mockGetMyCareer.mockRejectedValue(new Error("offline"));
      const { result } = await renderCareer();
      await waitFor(() => expect(result.current.loadError).toBe(true));
      return result;
    };

    it("never holds a partner's name", async () => {
      mockGetMyCareer.mockResolvedValue(mockCareerData);
      const { result } = await renderCareer();
      await waitFor(() => expect(result.current.loading).toBe(false));

      const copy = JSON.stringify(client.getQueryData(KEY));
      expect(copy).toContain("res1");
      expect(copy).not.toContain("Martin");
      expect(result.current.savedAt).toBeNull();
    });

    it("is not written for the next account", async () => {
      (isSameSession as jest.Mock).mockReturnValue(false);
      mockGetMyCareer.mockResolvedValue(mockCareerData);
      const { result } = await renderCareer();
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(client.getQueryData(KEY)).toBeUndefined();
    });

    it("shows results and registrations when nothing could be read", async () => {
      const result = await openOffline(HOUR);
      expect(result.current.results).toEqual([{ id: "res1" }]);
      expect(result.current.registrations).toEqual([{ id: "r1" }]);
      expect(result.current.partnerships).toEqual([]);
      expect(result.current.savedAt).toEqual(expect.any(Number));
      expect(syncCompetitionEveReminders).not.toHaveBeenCalled();
    });

    it("is not shown after a day", async () => {
      const result = await openOffline(25 * HOUR);
      expect(result.current.results).toEqual([]);
      expect(result.current.savedAt).toBeNull();
    });

    it("never replaces what this screen already read", async () => {
      mockGetMyCareer.mockResolvedValueOnce(mockCareerData);
      mockGetMyCareer.mockRejectedValue(new Error("offline"));
      const { result } = await renderCareer();
      await waitFor(() => expect(result.current.loading).toBe(false));
      await act(async () => result.current.refresh());
      expect(result.current.loadError).toBe(true);
      expect(result.current.partnerships).toEqual(mockCareerData.partnerships);
      expect(result.current.savedAt).toBeNull();
    });
  });
});

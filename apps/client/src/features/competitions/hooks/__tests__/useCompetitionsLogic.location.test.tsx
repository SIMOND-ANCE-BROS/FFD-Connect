/** The position is asked for once, then only on request (#1417). */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import * as Location from "expo-location";
import React from "react";
import { Linking } from "react-native";
import { useCguStore } from "../../../../stores/cgu.store";
import { useCompetitionsLogic } from "../useCompetitionsLogic";

// Same objects at every render, as in the app: the hook depends on them.
jest.mock("../../context/CompetitionContext", () => {
  const repository = {
    getCompetitions: jest
      .fn()
      .mockResolvedValue({ data: [], meta: { hasMore: false } }),
  };
  return { useCompetitionRepository: () => repository };
});
jest.mock("../../../../features/auth/context/AuthContext", () => {
  const auth = {
    getAuthConfig: jest.fn().mockResolvedValue({ role: "GUEST" }),
  };
  return { useAuthRepository: () => auth };
});
jest.mock("../../../../context/ThemeContext", () => {
  const value = { theme: {} };
  return { useTheme: () => value };
});

const current = jest.mocked(Location.getForegroundPermissionsAsync);
const request = jest.mocked(Location.requestForegroundPermissionsAsync);
const permission = (status: string, canAskAgain = true) =>
  ({ status, canAskAgain }) as Location.LocationPermissionResponse;

const renderLogic = async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const hook = await renderHook(() => useCompetitionsLogic(), {
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  await waitFor(() => expect(current).toHaveBeenCalled());
  await act(async () => {});
  return hook;
};

describe("useCompetitionsLogic location", () => {
  beforeEach(() => {
    useCguStore.setState({ settled: true });
    current.mockClear();
    request.mockClear();
    request.mockResolvedValue(permission("denied"));
  });

  it("asks the first time", async () => {
    current.mockResolvedValue(permission("undetermined"));
    await renderLogic();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("waits for the answer to the terms of use (#1441)", async () => {
    useCguStore.setState({ settled: false });
    current.mockResolvedValue(permission("undetermined"));
    await renderLogic();
    expect(request).not.toHaveBeenCalled();

    await act(async () => useCguStore.getState().setSettled(true));
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("reads a position already allowed without waiting, once", async () => {
    useCguStore.setState({ settled: false });
    current.mockResolvedValue(permission("granted"));
    const read = jest.mocked(Location.getCurrentPositionAsync);
    read.mockClear();
    const { result } = await renderLogic();
    expect(result.current.state.userLocation).not.toBeNull();

    await act(async () => useCguStore.getState().setSettled(true));
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("does not ask again after a refusal, until the user wants it", async () => {
    current.mockResolvedValue(permission("denied"));
    const { result } = await renderLogic();
    expect(request).not.toHaveBeenCalled();

    request.mockResolvedValue(permission("granted"));
    await act(() => result.current.actions.enableLocation());
    expect(request).toHaveBeenCalledTimes(1);
    expect(result.current.state.userLocation).toEqual({
      latitude: 0,
      longitude: 0,
    });
  });

  it("opens the system settings once the dialog is blocked", async () => {
    const openSettings = jest
      .spyOn(Linking, "openSettings")
      .mockResolvedValue(undefined);
    current.mockResolvedValue(permission("denied", false));
    const { result } = await renderLogic();
    await act(() => result.current.actions.enableLocation());
    expect(openSettings).toHaveBeenCalledTimes(1);
    expect(request).not.toHaveBeenCalled();
  });
});

import { act, renderHook, waitFor } from "@testing-library/react-native";
import React from "react";
import { Appearance, Keyboard } from "react-native";
import { AuthProvider } from "../../features/auth/context/AuthContext";
import { ThemeProvider, useTheme } from "../ThemeContext";

jest.mock("react-native", (): Record<string, unknown> => {
  const actual: Record<string, unknown> = jest.requireActual(
    "@react-native/jest-preset/jest/mock",
  );
  return {
    ...actual,
    Platform: { OS: "ios", select: (obj: Record<string, unknown>) => obj.ios },
    useColorScheme: jest.fn(() => "dark"),
    Appearance: { setColorScheme: jest.fn() },
    Keyboard: { addListener: jest.fn(() => ({ remove: jest.fn() })) },
  };
});

describe("ThemeContext", () => {
  const mockAuth = {
    getAuthConfig: jest.fn(),
    saveAuthConfig: jest.fn(),
    login: jest.fn(),
    loginAsGuest: jest.fn(),
    logout: jest.fn(),
    setBiometricsEnabled: jest.fn(),
    setLicensePhoto: jest.fn(),
    setDefaultLibraryFilter: jest.fn(),
    setDefaultCompetitionScope: jest.fn(),
    setDefaultCompetitionStatus: jest.fn(),
    setAppTheme: jest.fn(),
    setAnimationsEnabled: jest.fn(),
    setDancerProfile: jest.fn(),
    setWdsfLicenseEnabled: jest.fn(),
    setRegistrationPolicy: jest.fn(),
    getProfile: jest.fn(),
    verifyWdsfLicense: jest.fn(),
    setClubLogo: jest.fn(),
    saveWdsfToBackend: jest.fn(),
    getClubDashboardConfig: jest.fn(),
    setClubDashboardConfig: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockAuth.getAuthConfig.mockResolvedValue({
      appTheme: "system",
      animationsEnabled: true,
    });
  });

  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <AuthProvider implementation={mockAuth}>
      <ThemeProvider>{children}</ThemeProvider>
    </AuthProvider>
  );

  it("loads theme preference and toggles settings", async () => {
    const { result } = await renderHook(() => useTheme(), { wrapper });

    await act(async () => {
      await waitFor(() => {
        expect(result.current.preference).toBe("system");
      });
    });

    await act(async () => {
      await result.current.setPreference("dark");
    });
    expect(mockAuth.setAppTheme).toHaveBeenCalledWith("dark");

    await act(async () => {
      await result.current.toggleAnimations();
    });
    expect(mockAuth.setAnimationsEnabled).toHaveBeenCalled();
  });

  it("gives its setting to the system, once loaded (#1490)", async () => {
    const setScheme = jest.mocked(Appearance.setColorScheme);
    mockAuth.getAuthConfig.mockResolvedValue({ appTheme: "light" });
    const { result } = await renderHook(() => useTheme(), { wrapper });
    await waitFor(() => expect(setScheme).toHaveBeenCalledWith("light"));
    expect(setScheme).toHaveBeenCalledTimes(1);

    await act(() => result.current.setPreference("system"));
    expect(setScheme).toHaveBeenLastCalledWith("auto");
  });

  it("gives it again to the iOS keyboard window, unless it follows the phone (#1509)", async () => {
    const setScheme = jest.mocked(Appearance.setColorScheme);
    const addListener = jest.mocked(Keyboard.addListener);
    mockAuth.getAuthConfig.mockResolvedValue({ appTheme: "light" });
    const { result } = await renderHook(() => useTheme(), { wrapper });
    await waitFor(() => expect(addListener).toHaveBeenCalledTimes(2));

    setScheme.mockClear();
    addListener.mock.calls[0]?.[1]({} as never);
    expect(setScheme).toHaveBeenCalledWith("light");

    await act(() => result.current.setPreference("system"));
    for (const { value } of addListener.mock.results) {
      expect(value.remove).toHaveBeenCalled();
    }
    expect(addListener).toHaveBeenCalledTimes(2);
  });
});

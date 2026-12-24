import React, { PropsWithChildren } from "react";
import { render } from "@testing-library/react-native";
import App from "../App.web";

jest.mock("../src/features/auth/context/AuthContext", () => ({
  AuthProvider: ({ children }: PropsWithChildren) => children,
}));
jest.mock("../src/features/player/context/TrackContext", () => ({
  TrackProvider: ({ children }: PropsWithChildren) => children,
}));
jest.mock("../src/features/player/context/LibraryContext", () => ({
  LibraryProvider: ({ children }: PropsWithChildren) => children,
}));
jest.mock("../src/features/player/context/PlayerContext.web", () => ({
  PlayerProvider: ({ children }: PropsWithChildren) => children,
}));
jest.mock("../src/features/competitions/context/CompetitionContext", () => ({
  CompetitionProvider: ({ children }: PropsWithChildren) => children,
}));
jest.mock("../src/features/performance/context/PerformanceContext.web", () => ({
  PerformanceProvider: ({ children }: PropsWithChildren) => children,
}));
jest.mock("../src/context/ThemeContext", () => ({
  ThemeProvider: ({ children }: PropsWithChildren) => children,
  useTheme: () => ({
    theme: { statusBarStyle: "default", background: "white" },
    isDark: false,
  }),
}));
jest.mock("../src/navigation/AppNavigator", () => ({
  AppNavigator: () => null,
}));

const mockStopCapabilities = jest.fn();
const mockWatchCapabilities = jest.fn(() => mockStopCapabilities);
jest.mock("../src/stores/capability.store", () => ({
  watchCapabilities: () => mockWatchCapabilities(),
}));

const mockStopClubLogo = jest.fn();
const mockWatchClubLogo = jest.fn(() => mockStopClubLogo);
const mockInitClubLogo = jest.fn().mockResolvedValue(undefined);
jest.mock("../src/stores/club.store", () => ({
  ...jest.requireActual<typeof import("../src/stores/club.store")>(
    "../src/stores/club.store",
  ),
  initClubLogo: () => mockInitClubLogo(),
  watchClubLogo: () => mockWatchClubLogo(),
}));

test("follows the account's capabilities and club logo, like the phone app (#1272)", async () => {
  const { unmount } = await render(<App />);
  expect(mockWatchCapabilities).toHaveBeenCalledTimes(1);
  expect(mockInitClubLogo).toHaveBeenCalledTimes(1);
  expect(mockWatchClubLogo).toHaveBeenCalledTimes(1);

  await unmount();
  expect(mockStopCapabilities).toHaveBeenCalledTimes(1);
  expect(mockStopClubLogo).toHaveBeenCalledTimes(1);
});

/**
 * Notification tapped while the app was closed (#1288), on the REAL navigation
 * container: the mocked one of AppNavigator.test.tsx hid that `getState()`
 * stays undefined until a first navigation.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, render, waitFor } from "@testing-library/react-native";
import * as SecureStore from "expo-secure-store";
import React from "react";
import { useAuthStore } from "../../stores/auth.store";
import { AppNavigator } from "../AppNavigator";

jest.mock("../../context/ThemeContext", () => ({
  useTheme: () => ({ theme: { background: "#fff" }, isDark: false }),
}));
// The native stack needs native views: same router, plain rendering.
jest.mock("@react-navigation/native-stack", () => {
  const nav = jest.requireActual<typeof import("@react-navigation/native")>(
    "@react-navigation/native",
  );
  const { Fragment } = jest.requireActual<typeof import("react")>("react");
  const Navigator = ({ children }: { children: React.ReactNode }) => {
    const { state, descriptors, NavigationContent } = nav.useNavigationBuilder(
      nav.StackRouter,
      { children },
    );
    return (
      <NavigationContent>
        {state.routes.map((route) => (
          <Fragment key={route.key}>{descriptors[route.key].render()}</Fragment>
        ))}
      </NavigationContent>
    );
  };
  return { createNativeStackNavigator: nav.createNavigatorFactory(Navigator) };
});
jest.mock("../MainTabs", () => ({ MainTabs: () => null }));
jest.mock("../../features/license/screens/LicenseClaimScreen", () => {
  const { Text } =
    jest.requireActual<typeof import("react-native")>("react-native");
  return { LicenseClaimScreen: () => <Text>Licence claim</Text> };
});
jest.mock("../../features/player/components/MiniPlayer", () => ({
  MiniPlayer: () => null,
}));
jest.mock("../../features/auth/context/AuthContext", () => ({
  ...jest.requireActual("../../features/auth/context/AuthContext"),
  useAuthRepository: () => ({ logout: jest.fn() }),
}));
jest.mock("../../features/legal/CguAcceptanceModal", () => ({
  CguAcceptanceModal: () => null,
}));
jest.mock("../../features/legal/PrivacyPolicyNotice", () => ({
  PrivacyPolicyNotice: () => null,
}));

const tapNotification = () =>
  useAuthStore
    .getState()
    .setPendingDeepLink({ screen: "LicenseClaim", params: undefined });

describe("AppNavigator, first navigation from a notification", () => {
  beforeEach(async () => {
    // A session, not only preferences that say so (#1557).
    jest.mocked(SecureStore.getItemAsync).mockResolvedValue("a-token");
    await AsyncStorage.setItem(
      "auth_config",
      JSON.stringify({ isLoggedIn: true, role: "LICENSEE" }),
    );
    useAuthStore.setState({ pendingDeepLink: null });
  });

  it("opens its screen when the tap launched the app", async () => {
    tapNotification();
    const { findByText } = await render(<AppNavigator />);

    expect(await findByText("Licence claim")).toBeTruthy();
    expect(useAuthStore.getState().pendingDeepLink).toBeNull();
  });

  it("opens its screen when the user has not navigated yet", async () => {
    const { findByText, queryByText } = await render(<AppNavigator />);
    await waitFor(() => expect(useAuthStore.getState().isLoggedIn).toBe(true));
    expect(queryByText("Licence claim")).toBeNull();

    await act(() => tapNotification());

    expect(await findByText("Licence claim")).toBeTruthy();
  });
});

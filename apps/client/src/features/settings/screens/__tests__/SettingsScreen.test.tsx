import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import * as ImagePicker from "expo-image-picker";
import React from "react";
import { Alert } from "react-native";
import { BackendService } from "../../../../services/BackendService";
import { AuthService } from "../../../auth/services/AuthService";
import { createMockScreenProps } from "../../../../utils/testUtils";
import { SettingsScreen } from "../SettingsScreen";

// Cloche de notifs = React Query → hors périmètre de ce test (testée à part).
jest.mock("../../../../components/NotificationBell", () => ({
  NotificationBell: () => null,
}));

jest.mock("../../../../services/BackendService", () => ({
  BackendService: {
    checkHealth: jest.fn(),
  },
}));

type MockAuthContext = {
  getAuthConfig: jest.Mock;
  setDefaultLibraryFilter: jest.Mock;
  setDefaultCompetitionScope: jest.Mock;
  setDefaultCompetitionStatus: jest.Mock;
  setRegistrationPolicy: jest.Mock;
  setBiometricsEnabled: jest.Mock;
  setLicensePhoto: jest.Mock;
  logout: jest.Mock;
  getProfile?: jest.Mock;
  syncRolesFromProfile?: jest.Mock;
};
type MockThemeContext = {
  theme: Record<string, string | boolean>;
  preference: string;
  setPreference: jest.Mock;
  isDark: boolean;
  animationsEnabled: boolean;
  toggleAnimations: jest.Mock;
};
const mockAuthStore: { current: MockAuthContext } = {
  current: {} as unknown as MockAuthContext,
};
const mockThemeStore: { current: MockThemeContext } = {
  current: {} as unknown as MockThemeContext,
};
jest.mock("../../../../context/ThemeContext", () => ({
  useTheme: () => mockThemeStore.current,
  ThemeProvider: ({ children }: { children: React.ReactNode }) => children,
  ThemePreference: {},
}));
const mockBackendHealth = { checkHealth: jest.fn().mockResolvedValue(true) };
jest.mock("../../../../hooks/useBackendHealth", () => ({
  useBackendHealth: () => ({
    isOnline: true,
    lastCheck: null,
    checkHealth: mockBackendHealth.checkHealth,
  }),
}));
jest.mock("../../../../features/auth/context/AuthContext", () => ({
  useAuthRepository: () => mockAuthStore.current,
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock("../../../../utils/biometrics-adapter", () => ({
  __esModule: true,
  default: {
    isSensorAvailable: jest.fn(),
    simplePrompt: jest.fn(),
  },
  BiometryTypes: { FaceID: "FaceID", TouchID: "TouchID" },
}));

jest.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: jest
    .fn()
    .mockResolvedValue({ status: "granted" }),
  launchImageLibraryAsync: jest.fn(),
  MediaTypeOptions: {
    Images: "images",
  },
}));

jest.mock("expo-device", () => ({
  osVersion: "1.0.0",
  osBuildId: "1",
}));

import type {
  MockIconProps,
  MockTextProps,
  MockViewProps,
} from "../../../../__tests__/mocks/types";
import biometricsAdapter from "../../../../utils/biometrics-adapter";

jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  const MockIcon = (props: MockIconProps) =>
    require("react").createElement(View, props);
  return new Proxy({}, { get: () => MockIcon });
});

jest.mock("react-native-safe-area-context", () => {
  const { View } = require("react-native");
  return {
    SafeAreaView: (props: MockViewProps) =>
      require("react").createElement(View, props),
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});

jest.mock("../../../../components/AppText");
// The section queries React Query (admin badge); its own suite covers that.
jest.mock(
  "../../../track-corrections/components/TrackCorrectionsSettingsSection",
  () => {
    const { Text, TouchableOpacity } = require("react-native");
    const ReactMock = require("react");
    return {
      TrackCorrectionsSettingsSection: ({
        onOpenMine,
        onOpenReview,
      }: {
        onOpenMine: () => void;
        onOpenReview: () => void;
      }) =>
        ReactMock.createElement(
          ReactMock.Fragment,
          null,
          ReactMock.createElement(
            TouchableOpacity,
            { testID: "mock-open-mine", onPress: onOpenMine },
            ReactMock.createElement(Text, null, "mine"),
          ),
          ReactMock.createElement(
            TouchableOpacity,
            { testID: "mock-open-review", onPress: onOpenReview },
            ReactMock.createElement(Text, null, "review"),
          ),
        ),
    };
  },
);

jest.mock("../../../competitions/components/ReportModal", () => {
  const { View } = require("react-native");
  return {
    ReportModal: ({
      visible,
      initialType,
    }: {
      visible: boolean;
      initialType: string;
    }) =>
      visible
        ? require("react").createElement(View, {
            testID: `report-modal-${initialType}`,
          })
        : null,
  };
});

jest.mock("../../components/ChangePasswordModal", () => {
  const { View } = require("react-native");
  return {
    ChangePasswordModal: () =>
      require("react").createElement(View, {
        testID: "change-password-modal-mock",
      }),
  };
});

jest.mock("../../components/ImpersonationModal", () => ({
  ImpersonationModal: () => null,
}));

// Mock the Zustand auth store for logout flow
const mockRefreshAuth = jest.fn().mockResolvedValue(undefined);
const mockStoreRole: { current: string | null } = { current: null };
const mockStoreRoles: { current: string[] } = { current: [] };
const mockIsAdmin: { current: boolean } = { current: false };
jest.mock("../../../../stores/auth.store", () => ({
  useAuthStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      refreshAuth: mockRefreshAuth,
      role: mockStoreRole.current,
      roles: mockStoreRoles.current,
      hasRole: (r: string) => r === "ADMIN" && mockIsAdmin.current,
    }),
}));

const mockLoadPreferences = jest.fn();
jest.mock("../../../../stores/notificationPreferences.store", () => ({
  useNotificationPreferencesStore: (
    selector: (s: Record<string, unknown>) => unknown,
  ) => selector({ preferences: [], load: mockLoadPreferences }),
}));

const mockLoggerError = jest.fn();
jest.mock("../../../../utils/logger", () => ({
  createLogger: () => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    // Called at import time, before mockLoggerError exists: defer the lookup.
    error: (...args: unknown[]) => mockLoggerError(...args) as unknown,
  }),
}));

jest.mock("../../../../stores/club.store", () => ({
  useClubLogo: jest.fn(() => ({ clubLogoUri: null, setClubLogo: jest.fn() })),
  useClubStore: Object.assign(
    jest.fn((sel: (s: Record<string, unknown>) => unknown) =>
      sel({ repository: {} }),
    ),
    {
      getState: jest.fn(() => ({
        setRepository: jest.fn(),
        setClubLogoUri: jest.fn(),
      })),
    },
  ),
  useClubRepository: jest.fn(() => ({})),
}));

jest.mock("../../../../services/api/payment-provider-api", () => ({
  ...jest.requireActual("../../../../services/api/payment-provider-api"),
  PaymentProviderApi: {
    getStatus: jest.fn().mockResolvedValue(null),
    setProvider: jest.fn(),
  },
}));

jest.mock("../../../club/services/ClubService", () => ({
  ClubService: {
    getHelloAssoStatus: jest.fn().mockResolvedValue({ registrationMode: null }),
    getMembers: jest.fn().mockResolvedValue([]),
    getMyClubRegistrationMode: jest
      .fn()
      .mockResolvedValue({ registrationMode: "MEMBERS_AUTO_CONFIRM" }),
  },
}));

jest.mock("@react-navigation/native", () => {
  const R = require("react");
  return {
    useFocusEffect: (callback: () => void) => {
      const savedCallback = R.useRef(callback);
      savedCallback.current = callback;
      R.useEffect(() => {
        savedCallback.current();
      }, []);
    },
  };
});

mockThemeStore.current = {
  theme: {
    background: "#fff",
    surface: "#f2f2f2",
    text: "#111",
    textSecondary: "#666",
    primary: "#3b82f6",
    border: "#e5e7eb",
    dark: false,
  },
  preference: "system",
  setPreference: jest.fn().mockResolvedValue(undefined),
  isDark: false,
  animationsEnabled: true,
  toggleAnimations: jest.fn().mockResolvedValue(undefined),
};
mockAuthStore.current = {
  getAuthConfig: jest.fn().mockResolvedValue({
    role: "LICENSEE",
    defaultLibraryFilter: "default",
    defaultCompetitionScope: "all",
    defaultCompetitionStatus: "UPCOMING",
    biometricsEnabled: false,
    licensePhotoUri: "path/to/photo",
  }),
  setDefaultLibraryFilter: jest.fn(),
  setDefaultCompetitionScope: jest.fn(),
  setDefaultCompetitionStatus: jest.fn(),
  setRegistrationPolicy: jest.fn(),
  setBiometricsEnabled: jest.fn(),
  setLicensePhoto: jest.fn(),
  logout: jest.fn(),
};

const createTestProps = () => createMockScreenProps("Settings", undefined);

describe("SettingsScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRefreshAuth.mockClear();
    mockStoreRole.current = null;
    jest.spyOn(Alert, "alert").mockImplementation(jest.fn());
    (BackendService.checkHealth as jest.Mock).mockResolvedValue(true);
    // Reset defaults for mockAuth and mockThemeContext
    mockAuthStore.current.getAuthConfig.mockResolvedValue({
      role: "LICENSEE",
      defaultLibraryFilter: "default",
      defaultCompetitionScope: "all",
      defaultCompetitionStatus: "UPCOMING",
      biometricsEnabled: false,
      licensePhotoUri: "path/to/photo",
    });
    (biometricsAdapter.isSensorAvailable as jest.Mock).mockResolvedValue({
      available: true,
      biometryType: "FaceID",
    });
    (biometricsAdapter.simplePrompt as jest.Mock).mockResolvedValue({
      success: true,
    });
  });

  describe("impersonation entry", () => {
    const withProfile = (isStoreReview?: boolean) => {
      mockIsAdmin.current = true;
      mockAuthStore.current.getProfile = jest.fn().mockResolvedValue({
        email: "a@x.fr",
        role: "ADMIN",
        roles: ["ADMIN"],
        ...(isStoreReview === undefined ? {} : { isStoreReview }),
      });
      mockAuthStore.current.syncRolesFromProfile = jest
        .fn()
        .mockResolvedValue({ role: "ADMIN" });
    };

    afterEach(() => {
      mockIsAdmin.current = false;
      delete mockAuthStore.current.getProfile;
      delete mockAuthStore.current.syncRolesFromProfile;
    });

    it("is offered to an admin", async () => {
      withProfile(false);
      const { findByTestId } = await render(
        <SettingsScreen {...createTestProps()} />,
      );
      expect(await findByTestId("settings-impersonation-button")).toBeTruthy();
    });

    it("is hidden from the store-review account, which the API refuses", async () => {
      withProfile(true);
      const { queryByTestId } = await render(
        <SettingsScreen {...createTestProps()} />,
      );
      await waitFor(() =>
        expect(mockAuthStore.current.getProfile).toHaveBeenCalled(),
      );
      await act(async () => {});
      expect(queryByTestId("settings-impersonation-button")).toBeNull();
    });
  });

  describe("space switch", () => {
    afterEach(() => {
      mockStoreRoles.current = [];
    });

    it("logs the failure and tells the user instead of swallowing it", async () => {
      mockStoreRoles.current = ["LICENSEE", "CLUB"];
      const boom = new Error("storage full");
      jest.spyOn(AuthService, "setActiveSpace").mockRejectedValueOnce(boom);
      const { getByTestId } = await render(
        <SettingsScreen {...createTestProps()} />,
      );

      await fireEvent.press(getByTestId("settings-space-pill"));
      await act(async () => {
        await fireEvent.press(getByTestId("settings-space-CLUB"));
      });

      await waitFor(() =>
        expect(Alert.alert).toHaveBeenCalledWith(
          "Erreur",
          "Impossible de changer d'espace.",
        ),
      );
      expect(mockLoggerError).toHaveBeenCalledWith(
        expect.stringContaining("space"),
        boom,
      );
    });
  });

  it("renders correctly and loads data", async () => {
    const props = createTestProps();
    const { getByText } = await render(<SettingsScreen {...props} />);

    await waitFor(() => {
      expect(getByText("Réglages")).toBeTruthy();
      expect(mockAuthStore.current.getAuthConfig).toHaveBeenCalled();
    });
  });

  it("opens the track correction screens from the Musiques section", async () => {
    const props = createTestProps();
    const { findByTestId, getByTestId } = await render(
      <SettingsScreen {...props} />,
    );

    await fireEvent.press(await findByTestId("mock-open-mine"));
    expect(props.navigation.navigate).toHaveBeenCalledWith(
      "MyTrackCorrections",
    );
    await fireEvent.press(getByTestId("mock-open-review"));
    expect(props.navigation.navigate).toHaveBeenCalledWith(
      "TrackCorrectionsReview",
    );
  });

  it("handles logout flow", async () => {
    const props = createTestProps();
    const { getByTestId } = await render(<SettingsScreen {...props} />);
    await waitFor(() =>
      expect(getByTestId("settings-logout-button")).toBeTruthy(),
    );

    await fireEvent.press(getByTestId("settings-logout-button"));

    expect(Alert.alert).toHaveBeenCalledWith(
      "Déconnexion",
      "Voulez-vous vraiment vous déconnecter ?",
      expect.any(Array),
    );

    const alertCalls = (Alert.alert as jest.Mock).mock.calls;
    const logoutAction = alertCalls[0][2][1];
    await act(async () => {
      await logoutAction.onPress();
    });

    expect(mockAuthStore.current.logout).toHaveBeenCalled();
    // Auth state refresh triggers navigator swap to AuthStack
    expect(mockRefreshAuth).toHaveBeenCalled();
  });

  it.each([
    ["settings-open-notifications", "notifications"],
    ["settings-open-display", "display"],
    ["settings-open-privacy", "privacy"],
    ["settings-tech-info-button", "about"],
  ])("opens the page behind %s", async (testID, page) => {
    const props = createTestProps();
    const { findByTestId } = await render(<SettingsScreen {...props} />);
    await fireEvent.press(await findByTestId(testID));
    expect(props.navigation.navigate).toHaveBeenCalledWith("SettingsPage", {
      page,
    });
  });

  it("offers the club page to a club only", async () => {
    const licensee = await render(<SettingsScreen {...createTestProps()} />);
    await licensee.findByTestId("settings-open-privacy");
    expect(licensee.queryByTestId("settings-open-club")).toBeNull();
    await licensee.unmount();

    mockAuthStore.current.getAuthConfig.mockResolvedValue({ role: "CLUB" });
    const props = createTestProps();
    const club = await render(<SettingsScreen {...props} />);
    await fireEvent.press(await club.findByTestId("settings-open-club"));
    expect(props.navigation.navigate).toHaveBeenCalledWith("SettingsPage", {
      page: "club",
    });
  });

  it("gives a guest the sign-in, and no account row", async () => {
    mockAuthStore.current.getAuthConfig.mockResolvedValue({ role: "GUEST" });
    const { findByTestId, queryByTestId } = await render(
      <SettingsScreen {...createTestProps()} />,
    );
    expect(await findByTestId("settings-login-button")).toBeTruthy();
    expect(queryByTestId("settings-logout-button")).toBeNull();
    expect(queryByTestId("settings-change-password-button")).toBeNull();
    expect(queryByTestId("settings-open-notifications")).toBeNull();
  });

  it("asks the API nothing about an account for a guest (#1520)", async () => {
    mockStoreRole.current = "GUEST";
    mockAuthStore.current.getAuthConfig.mockResolvedValue({ role: "GUEST" });
    const getProfile = jest.fn().mockResolvedValue({});
    mockAuthStore.current.getProfile = getProfile;
    const { findByTestId } = await render(
      <SettingsScreen {...createTestProps()} />,
    );
    await findByTestId("settings-login-button");
    expect(mockLoadPreferences).not.toHaveBeenCalled();
    expect(getProfile).not.toHaveBeenCalled();
  });

  it("loads the notification preferences of an account", async () => {
    const { findByTestId } = await render(
      <SettingsScreen {...createTestProps()} />,
    );
    await findByTestId("settings-logout-button");
    expect(mockLoadPreferences).toHaveBeenCalled();
  });

  it.each([
    ["settings-report-bug-button", "BUG"],
    ["settings-report-idea-button", "FEATURE"],
  ])("%s opens the form on the right subject", async (testID, type) => {
    const { findByTestId, queryByTestId, getByTestId } = await render(
      <SettingsScreen {...createTestProps()} />,
    );
    const row = await findByTestId(testID);
    expect(queryByTestId(`report-modal-${type}`)).toBeNull();
    await fireEvent.press(row);
    expect(getByTestId(`report-modal-${type}`)).toBeTruthy();
  });

  it("handles biometrics toggle success", async () => {
    const { getByTestId } = await render(
      <SettingsScreen {...createTestProps()} />,
    );

    await waitFor(() =>
      expect(getByTestId("settings-biometrics-switch")).toBeTruthy(),
    );

    await fireEvent(
      getByTestId("settings-biometrics-switch"),
      "onValueChange",
      true,
    );

    await waitFor(() => {
      expect(biometricsAdapter.simplePrompt).toHaveBeenCalled();
      expect(mockAuthStore.current.setBiometricsEnabled).toHaveBeenCalledWith(
        true,
      );
    });
  });

  it("handles biometrics toggle failure", async () => {
    (biometricsAdapter.simplePrompt as jest.Mock).mockResolvedValueOnce({
      success: false,
    });

    const { getByTestId } = await render(
      <SettingsScreen {...createTestProps()} />,
    );
    await waitFor(() =>
      expect(getByTestId("settings-biometrics-switch")).toBeTruthy(),
    );

    await fireEvent(
      getByTestId("settings-biometrics-switch"),
      "onValueChange",
      true,
    );

    await waitFor(() => {
      expect(biometricsAdapter.simplePrompt).toHaveBeenCalled();
      expect(Alert.alert).toHaveBeenCalledWith(
        "Erreur",
        "Authentification échouée.",
      );
    });
  });

  it("handles image picker successfully", async () => {
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [{ uri: "new/pht" }],
    });

    const { getByTestId } = await render(
      <SettingsScreen {...createTestProps()} />,
    );
    await waitFor(() =>
      expect(getByTestId("settings-avatar-button")).toBeTruthy(),
    );

    await fireEvent.press(getByTestId("settings-avatar-button"));

    await waitFor(() => {
      // The compressed copy (#25) is stored, not the gallery original.
      expect(mockAuthStore.current.setLicensePhoto).toHaveBeenCalledWith(
        "new/pht-compressed.jpg",
      );
      expect(Alert.alert).toHaveBeenCalledWith("Succès", "Photo mise à jour.");
    });
  });
});

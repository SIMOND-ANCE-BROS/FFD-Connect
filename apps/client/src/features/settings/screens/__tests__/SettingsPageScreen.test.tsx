import { act, fireEvent, render, screen } from "@testing-library/react-native";
import * as Clipboard from "expo-clipboard";
import React from "react";
import { Alert, Platform } from "react-native";
import type { SettingsPageId } from "../../utils/settingsPages";
import { SettingsPageScreen } from "../SettingsPageScreen";

const mockTheme = {
  background: "#fff",
  surface: "#f2f2f2",
  text: "#111",
  textSecondary: "#666",
  primary: "#3b82f6",
  border: "#e5e7eb",
};
jest.mock("../../../../context/ThemeContext", () => ({
  useTheme: () => ({ theme: mockTheme, isDark: false }),
}));

const mockCheckHealth = jest.fn();
jest.mock("../../../../hooks/useBackendHealth", () => ({
  useBackendHealth: () => ({ checkHealth: mockCheckHealth }),
}));

jest.mock("../../../../utils/appIdentity", () => ({
  getAppIdentity: () => ({
    running: "0.3.2",
    version: "0.3.1 (85)",
    environment: "Bêta (TestFlight)",
    code: "abc1234",
    update: "OTA 0.3.2",
    otaCompatibility: "def5678",
  }),
}));

const mockRole: { current: string } = { current: "LICENSEE" };
jest.mock("../../../../stores/auth.store", () => ({
  useAuthStore: (selector: (s: { role: string }) => unknown) =>
    selector({ role: mockRole.current }),
}));

const mockPreferences = {
  preferences: [] as unknown[],
  loading: false,
  pending: [],
  error: null,
  load: jest.fn(),
  setPreference: jest.fn(),
};
jest.mock("../../../../stores", () => ({
  useNotificationPreferencesStore: () => mockPreferences,
}));
jest.mock("../../components/TestNotificationRow", () => ({
  TestNotificationRow: () => null,
}));

const mockActions = {
  handleSetTheme: jest.fn().mockResolvedValue(undefined),
  handleToggleAnimations: jest.fn(),
  handleSetLibraryFilter: jest.fn().mockResolvedValue(undefined),
  handleSetCompetitionScope: jest.fn().mockResolvedValue(undefined),
  handleSetCompetitionStatus: jest.fn().mockResolvedValue(undefined),
  handleSetRegistrationPolicy: jest.fn().mockResolvedValue(undefined),
  handleDisconnectHelloAsso: jest.fn(),
  handleSetPaymentProvider: jest.fn().mockResolvedValue(undefined),
  setHelloAssoModalVisible: jest.fn(),
  handleToggleUsage: jest.fn(),
  handleAccountDeleted: jest.fn(),
  loadSettings: jest.fn().mockResolvedValue(undefined),
};
const mockUseSettingsLogic = jest.fn();
jest.mock("../../hooks/useSettingsLogic", () => ({
  useSettingsLogic: (options: unknown) => {
    mockUseSettingsLogic(options);
    return {
      state: {
        currentTheme: mockTheme,
        preference: "system",
        animationsEnabled: true,
        defaultFilter: "default",
        defaultCompetitionScope: "all",
        defaultCompetitionStatus: "UPCOMING",
        registrationPolicy: "CLUB_ONLY",
        helloAssoStatus: null,
        helloAssoModalVisible: false,
        paymentProviderStatus: null,
        usageEnabled: true,
      },
      actions: mockActions,
    };
  },
}));
jest.mock("../../components/HelloAssoModal", () => ({
  HelloAssoModal: () => null,
}));
jest.mock("../../components/SettingsClubDisciplinesSection", () => ({
  SettingsClubDisciplinesSection: () => null,
}));
jest.mock("../../components/DeleteAccountModal", () => {
  const { View } = require("react-native");
  return {
    DeleteAccountModal: ({ visible }: { visible: boolean }) =>
      visible
        ? require("react").createElement(View, { testID: "delete-modal" })
        : null,
  };
});
const mockExport = jest.fn();
const mockSave = jest.fn();
jest.mock("../../services/PrivacyService", () => ({
  exportAndShareMyData: () => mockExport() as unknown,
  saveMyDataOnPhone: () => mockSave() as unknown,
}));

const navigation = { navigate: jest.fn(), goBack: jest.fn() };
const renderPage = (page?: SettingsPageId) => {
  const props = {
    navigation,
    route: { key: "k", name: "SettingsPage", params: page && { page } },
  } as unknown as React.ComponentProps<typeof SettingsPageScreen>;
  return render(<SettingsPageScreen {...props} />);
};

describe("SettingsPageScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRole.current = "LICENSEE";
    mockPreferences.preferences = [];
    mockCheckHealth.mockResolvedValue(true);
    jest.spyOn(Alert, "alert").mockImplementation(() => {});
  });

  it("goes back to the settings", async () => {
    await renderPage("display");
    await fireEvent.press(screen.getByTestId("back-button"));
    expect(navigation.goBack).toHaveBeenCalled();
  });

  describe("about", () => {
    it("shows both versions, the server state and the legal texts", async () => {
      await renderPage();
      expect(await screen.findByText("En ligne")).toBeTruthy();
      expect(screen.getByText("0.3.2")).toBeTruthy();
      expect(screen.getByText("0.3.1 (85)")).toBeTruthy();
      await fireEvent.press(
        screen.getByTestId("settings-legal-privacy-button"),
      );
      expect(navigation.navigate).toHaveBeenCalledWith("Legal", {
        doc: "privacy",
      });
      await fireEvent.press(
        screen.getByTestId("settings-legal-accessibility-button"),
      );
      expect(navigation.navigate).toHaveBeenCalledWith("Legal", {
        doc: "accessibility",
      });
    });

    it("checks the server again on demand", async () => {
      mockCheckHealth.mockRejectedValueOnce(new Error("network"));
      await renderPage("about");
      expect(await screen.findByText("Injoignable")).toBeTruthy();
      await act(async () => {
        await fireEvent.press(screen.getByTestId("settings-server-status"));
      });
      expect(screen.getByText("En ligne")).toBeTruthy();
    });

    it("copies everything support needs, and says so", async () => {
      await renderPage("about");
      await screen.findByText("En ligne");
      await act(async () => {
        await fireEvent.press(screen.getByTestId("settings-copy-tech-info"));
      });
      const copied = (Clipboard.setStringAsync as jest.Mock).mock
        .calls[0][0] as string;
      expect(copied).toContain("Version : 0.3.2");
      expect(copied).toContain("Serveur : En ligne");
      expect(copied).toContain("Code : abc1234");
      expect(screen.getByText("Informations copiées")).toBeTruthy();
    });
  });

  describe("display", () => {
    it("holds the theme, the animations and the opening filters", async () => {
      await renderPage("display");
      await fireEvent.press(
        screen.getByTestId("settings-theme-segmented-dark"),
      );
      expect(mockActions.handleSetTheme).toHaveBeenCalledWith("dark");
      await fireEvent(
        screen.getByTestId("settings-animations-switch"),
        "onValueChange",
        false,
      );
      expect(mockActions.handleToggleAnimations).toHaveBeenCalled();
      await fireEvent.press(
        screen.getByTestId("settings-library-filter-tab-likes"),
      );
      expect(mockActions.handleSetLibraryFilter).toHaveBeenCalledWith("likes");
      await fireEvent.press(
        screen.getByTestId("settings-competition-scope-tab-registrant"),
      );
      expect(mockActions.handleSetCompetitionScope).toHaveBeenCalledWith(
        "registrant",
      );
      await fireEvent.press(
        screen.getByTestId("settings-competition-status-tab-LIVE"),
      );
      expect(mockActions.handleSetCompetitionStatus).toHaveBeenCalledWith(
        "LIVE",
      );
      // The settings home has just read the profile.
      expect(mockUseSettingsLogic).toHaveBeenCalledWith({ syncProfile: false });
    });

    it("keeps the opening filters to the dancer space", async () => {
      mockRole.current = "CLUB";
      await renderPage("display");
      expect(screen.queryByTestId("settings-library-filter-tab")).toBeNull();
    });
  });

  it("notifications: loads what the home could not, and toggles a type", async () => {
    const first = await renderPage("notifications");
    expect(mockPreferences.load).toHaveBeenCalledTimes(1);
    await first.unmount();

    mockPreferences.preferences = [
      { type: "T", label: "Résultats", description: "", enabled: true },
    ];
    await renderPage("notifications");
    expect(mockPreferences.load).toHaveBeenCalledTimes(1);
    await fireEvent(
      screen.getByTestId("notification-preference-T"),
      "onValueChange",
      false,
    );
    expect(mockPreferences.setPreference).toHaveBeenCalledWith("T", false);
  });

  it("club: changes who registers the members", async () => {
    mockRole.current = "CLUB";
    await renderPage("club");
    await fireEvent.press(
      screen.getByTestId("settings-reg-policy-MEMBER_AUTO"),
    );
    expect(mockActions.handleSetRegistrationPolicy).toHaveBeenCalledWith(
      "MEMBER_AUTO",
    );
  });

  describe("privacy", () => {
    it("tells the user when the export fails", async () => {
      mockExport.mockRejectedValueOnce(new Error("network"));
      await renderPage("privacy");
      await act(async () => {
        await fireEvent.press(
          screen.getByTestId("settings-export-data-button"),
        );
      });
      expect(Alert.alert).toHaveBeenCalledWith(
        "Erreur",
        expect.stringContaining("L'export a échoué"),
      );
    });

    describe("on Android (#926)", () => {
      beforeEach(() => {
        jest.replaceProperty(Platform, "OS", "android");
      });
      afterEach(() => {
        jest.restoreAllMocks();
      });

      const choose = async (label: string) => {
        await renderPage("privacy");
        await fireEvent.press(
          screen.getByTestId("settings-export-data-button"),
        );
        const buttons = (Alert.alert as jest.Mock).mock.calls[0][2] as {
          text: string;
          onPress?: () => void;
        }[];
        await act(async () =>
          buttons.find((b) => b.text === label)?.onPress?.(),
        );
      };

      it("shares the export", async () => {
        mockExport.mockResolvedValueOnce(undefined);
        await choose("Partager");
        expect(mockExport).toHaveBeenCalledTimes(1);
        expect(mockSave).not.toHaveBeenCalled();
      });

      it("saves the export and says so", async () => {
        mockSave.mockResolvedValueOnce(true);
        await choose("Enregistrer");
        expect(mockExport).not.toHaveBeenCalled();
        expect(Alert.alert).toHaveBeenLastCalledWith(
          "Données enregistrées",
          expect.any(String),
        );
      });

      it("stays silent when the folder picker is closed", async () => {
        mockSave.mockResolvedValueOnce(false);
        await choose("Enregistrer");
        expect(Alert.alert).toHaveBeenCalledTimes(1);
      });

      it("suggests another folder when the file cannot be saved", async () => {
        mockSave.mockRejectedValueOnce(new Error("SAVE_FAILED"));
        await choose("Enregistrer");
        expect(Alert.alert).toHaveBeenLastCalledWith(
          "Erreur",
          expect.stringContaining("Choisissez-en un autre"),
        );
      });
    });

    it("confirms before opening the account deletion", async () => {
      await renderPage("privacy");
      await fireEvent.press(
        screen.getByTestId("settings-delete-account-button"),
      );
      expect(screen.queryByTestId("delete-modal")).toBeNull();
      const buttons = (Alert.alert as jest.Mock).mock.calls[0][2] as {
        text: string;
        onPress?: () => void;
      }[];
      await act(async () => buttons[1].onPress?.());
      expect(screen.getByTestId("delete-modal")).toBeTruthy();
    });

    it("leaves a guest the audience switch only", async () => {
      mockRole.current = "GUEST";
      await renderPage("privacy");
      expect(screen.getByTestId("settings-usage-switch")).toBeTruthy();
      expect(screen.queryByTestId("settings-export-data-button")).toBeNull();
      expect(screen.queryByTestId("settings-delete-account-button")).toBeNull();
    });
  });
});

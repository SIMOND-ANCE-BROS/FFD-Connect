import { fireEvent, render } from "@testing-library/react-native";
import React, { PropsWithChildren } from "react";
import { Linking } from "react-native";
import { useTheme } from "../../../../context/ThemeContext";
import { createMockScreenProps } from "../../../../utils/testUtils";
import { useScannerLogic } from "../../hooks/useScannerLogic";
import { ScannerScreen } from "../ScannerScreen";
import { announce } from "../../../../utils/announce";

jest.mock("../../../../utils/announce", () => ({ announce: jest.fn() }));

jest.mock("../../hooks/useScannerLogic");
jest.mock("../../../../context/ThemeContext", () => ({
  ThemeProvider: ({ children }: PropsWithChildren) => <>{children}</>,
  useTheme: jest.fn(),
}));

describe("ScannerScreen", () => {
  const mockTheme = {
    background: "#fff",
    surface: "#f2f2f2",
    text: "#111",
    textSecondary: "#666",
    primary: "#3b82f6",
    border: "#e5e7eb",
    danger: "#ef4444",
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (useTheme as jest.Mock).mockReturnValue({ theme: mockTheme });
  });

  it("requests permission when denied but re-prompt is still allowed", async () => {
    const requestPermission = jest.fn().mockResolvedValue(undefined);
    (useScannerLogic as jest.Mock).mockReturnValue({
      state: {
        hasPermission: false,
        canAskAgain: true,
        torch: "off",
        isActive: false,
        isLoading: false,
        result: null,
        error: null,
      },
      actions: { requestPermission },
    });

    const { getByText } = await render(
      <ScannerScreen {...createMockScreenProps("Scanner", undefined)} />,
    );

    await fireEvent.press(getByText("Autoriser"));
    expect(requestPermission).toHaveBeenCalled();
  });

  it("opens Settings when permission is denied for good (canAskAgain false)", async () => {
    const requestPermission = jest.fn().mockResolvedValue(undefined);
    const openSettings = jest
      .spyOn(Linking, "openSettings")
      .mockResolvedValue(undefined);
    (useScannerLogic as jest.Mock).mockReturnValue({
      state: {
        hasPermission: false,
        canAskAgain: false,
        torch: "off",
        isActive: false,
        isLoading: false,
        result: null,
        error: null,
      },
      actions: { requestPermission },
    });

    const { getByText } = await render(
      <ScannerScreen {...createMockScreenProps("Scanner", undefined)} />,
    );

    await fireEvent.press(getByText("Ouvrir les Réglages"));
    expect(openSettings).toHaveBeenCalled();
    expect(requestPermission).not.toHaveBeenCalled();
    openSettings.mockRestore();
  });

  it.each([true, false])(
    "can be left when the camera is refused (canAskAgain %s)",
    async (canAskAgain) => {
      (useScannerLogic as jest.Mock).mockReturnValue({
        state: {
          hasPermission: false,
          canAskAgain,
          torch: "off",
          isActive: false,
          isLoading: false,
          result: null,
          error: null,
        },
        actions: { requestPermission: jest.fn() },
      });
      const props = createMockScreenProps("Scanner", undefined);

      const { getByLabelText } = await render(<ScannerScreen {...props} />);

      await fireEvent.press(getByLabelText("Retour"));
      expect(props.navigation.goBack).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    [true, "light"],
    [false, "dark"],
  ])(
    "keeps the iPhone's time readable in a light theme, camera allowed: %s (#1509)",
    async (hasPermission, statusBarStyle) => {
      (useTheme as jest.Mock).mockReturnValue({
        theme: { ...mockTheme, dark: false },
      });
      (useScannerLogic as jest.Mock).mockReturnValue({
        state: { hasPermission, canAskAgain: true, torch: "off" },
        actions: {},
      });
      const props = createMockScreenProps("Scanner", undefined);
      await render(<ScannerScreen {...props} />);
      expect(props.navigation.setOptions).toHaveBeenLastCalledWith({
        statusBarStyle,
      });
    },
  );

  it("renders the camera view when permission granted", async () => {
    (useScannerLogic as jest.Mock).mockReturnValue({
      state: {
        hasPermission: true,
        torch: "off",
        isActive: true,
        isLoading: false,
        result: null,
        error: null,
      },
      actions: {
        toggleTorch: jest.fn(),
        resetScan: jest.fn(),
        handleBarcodeScanned: jest.fn(),
      },
    });

    const { getByTestId } = await render(
      <ScannerScreen {...createMockScreenProps("Scanner", undefined)} />,
    );

    expect(getByTestId("scanner-camera-view")).toBeTruthy();
  });

  it("renders result overlay when scan is successful", async () => {
    (useScannerLogic as jest.Mock).mockReturnValue({
      state: {
        hasPermission: true,
        torch: "off",
        isActive: false,
        isLoading: false,
        result: {
          user: { firstName: "John", lastName: "Doe" },
          registrations: [
            { event: "Cha Cha", bibNumber: "123", status: "SUCCESS" },
          ],
        },
        error: null,
      },
      actions: {
        toggleTorch: jest.fn(),
        resetScan: jest.fn(),
        handleBarcodeScanned: jest.fn(),
      },
    });

    const { getByTestId, getByText } = await render(
      <ScannerScreen {...createMockScreenProps("Scanner", undefined)} />,
    );

    expect(getByTestId("scanner-result-overlay")).toBeTruthy();
    expect(getByText("John Doe")).toBeTruthy();
  });

  it("shows the unverified-QR warning returned by the backend (#168)", async () => {
    (useScannerLogic as jest.Mock).mockReturnValue({
      state: {
        hasPermission: true,
        torch: "off",
        isActive: false,
        isLoading: false,
        result: {
          user: { firstName: "John", lastName: "Doe" },
          registrations: [
            { event: "Cha Cha", bibNumber: "123", status: "SUCCESS" },
          ],
          qrVerification: {
            mode: "warn",
            status: "UNSIGNED",
            warning: "QR non vérifié : ancien QR non signé",
          },
        },
        error: null,
      },
      actions: {
        toggleTorch: jest.fn(),
        resetScan: jest.fn(),
        handleBarcodeScanned: jest.fn(),
      },
    });

    const { getByTestId, getByText } = await render(
      <ScannerScreen {...createMockScreenProps("Scanner", undefined)} />,
    );

    expect(getByTestId("scanner-qr-warning")).toBeTruthy();
    expect(getByText("QR non vérifié : ancien QR non signé")).toBeTruthy();
  });

  it("shows no QR warning when the QR is verified", async () => {
    (useScannerLogic as jest.Mock).mockReturnValue({
      state: {
        hasPermission: true,
        torch: "off",
        isActive: false,
        isLoading: false,
        result: {
          user: { firstName: "John", lastName: "Doe" },
          registrations: [
            { event: "Cha Cha", bibNumber: "123", status: "SUCCESS" },
          ],
          qrVerification: { mode: "warn", status: "VALID", warning: null },
        },
        error: null,
      },
      actions: {
        toggleTorch: jest.fn(),
        resetScan: jest.fn(),
        handleBarcodeScanned: jest.fn(),
      },
    });

    const { queryByTestId } = await render(
      <ScannerScreen {...createMockScreenProps("Scanner", undefined)} />,
    );

    expect(queryByTestId("scanner-qr-warning")).toBeNull();
  });

  it("renders error overlay when scan fails", async () => {
    (useScannerLogic as jest.Mock).mockReturnValue({
      state: {
        hasPermission: true,
        torch: "off",
        isActive: false,
        isLoading: false,
        result: null,
        error: "QR Code invalide",
      },
      actions: {
        toggleTorch: jest.fn(),
        resetScan: jest.fn(),
        handleBarcodeScanned: jest.fn(),
      },
    });

    const { getByTestId, getByText } = await render(
      <ScannerScreen {...createMockScreenProps("Scanner", undefined)} />,
    );

    expect(getByTestId("scanner-result-overlay")).toBeTruthy();
    expect(getByText("QR Code invalide")).toBeTruthy();
  });

  it("toggles flashlight when button pressed", async () => {
    const toggleTorch = jest.fn();
    (useScannerLogic as jest.Mock).mockReturnValue({
      state: {
        hasPermission: true,
        torch: "off",
        isActive: true,
        isLoading: false,
        result: null,
        error: null,
      },
      actions: {
        toggleTorch,
        resetScan: jest.fn(),
        handleBarcodeScanned: jest.fn(),
      },
    });

    const { getByTestId } = await render(
      <ScannerScreen {...createMockScreenProps("Scanner", undefined)} />,
    );

    await fireEvent.press(getByTestId("scanner-torch-toggle"));
    expect(toggleTorch).toHaveBeenCalled();
  });

  describe("screen reader (#22)", () => {
    const actions = {
      toggleTorch: jest.fn(),
      resetScan: jest.fn(),
      handleBarcodeScanned: jest.fn(),
    };

    it("announces the check-in verdict and reads each registration as one sentence", async () => {
      (useScannerLogic as jest.Mock).mockReturnValue({
        state: {
          hasPermission: true,
          torch: "off",
          isActive: false,
          isLoading: false,
          result: {
            user: { firstName: "John", lastName: "Doe" },
            registrations: [
              {
                event: "Cha Cha",
                bibNumber: 123,
                status: "SUCCESS",
                partner: "Jane",
              },
            ],
          },
          offlineResult: null,
          error: null,
        },
        actions,
      });

      const { getByRole, getByLabelText } = await render(
        <ScannerScreen {...createMockScreenProps("Scanner", undefined)} />,
      );

      expect(announce).toHaveBeenCalledWith(
        expect.stringMatching(/^Check-in réussi, John Doe, /),
      );
      expect(getByRole("header", { name: "CHECK-IN RÉUSSI" })).toBeTruthy();
      expect(
        getByLabelText(/dossard 123, validé, partenaire Jane$/),
      ).toBeTruthy();
      expect(
        getByRole("button", {
          name: "Fermer le résultat et scanner un autre code",
        }),
      ).toBeTruthy();
    });

    it("announces a refused access", async () => {
      (useScannerLogic as jest.Mock).mockReturnValue({
        state: {
          hasPermission: true,
          torch: "off",
          isActive: false,
          isLoading: false,
          result: {
            user: { firstName: "John", lastName: "Doe" },
            registrations: [
              { event: "Cha Cha", status: "ERROR", message: "Non inscrit" },
            ],
          },
          offlineResult: null,
          error: null,
        },
        actions,
      });

      const { getByRole } = await render(
        <ScannerScreen {...createMockScreenProps("Scanner", undefined)} />,
      );

      expect(getByRole("header", { name: "ACCÈS REFUSÉ" })).toBeTruthy();
      expect(announce).toHaveBeenCalledWith(
        expect.stringMatching(/^Accès refusé, John Doe, .*Non inscrit$/),
      );
    });

    it("announces nothing while the camera waits for a code", async () => {
      (useScannerLogic as jest.Mock).mockReturnValue({
        state: {
          hasPermission: true,
          torch: "off",
          isActive: true,
          isLoading: false,
          result: null,
          offlineResult: null,
          error: null,
        },
        actions,
      });

      const { getByRole } = await render(
        <ScannerScreen {...createMockScreenProps("Scanner", undefined)} />,
      );

      expect(announce).not.toHaveBeenCalled();
      expect(getByRole("button", { name: "Allumer la lampe" })).toBeTruthy();
      expect(getByRole("button", { name: "Retour" })).toBeTruthy();
    });
  });
});

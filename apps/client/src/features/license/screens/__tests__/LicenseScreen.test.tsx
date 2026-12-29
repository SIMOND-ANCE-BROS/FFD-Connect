import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";
import { StyleSheet } from "react-native";
import type { ReactTestRendererJSON } from "react-test-renderer";
import { expectSiblingBackdrop } from "../../../../__tests__/mocks/modalA11y";
import { STACKED_CARD_PEEK } from "../../../../components/StackedCard";
import { BETA_NOTICES } from "../../../../constants/betaNotices";
import { useTheme } from "../../../../context/ThemeContext";
import { useAuthStore } from "../../../../stores/auth.store";
import { useLicenseLogic } from "../../hooks/useLicenseLogic";
import { LicenseScreen } from "../LicenseScreen";

// Parental consent banner (#61): own suite; reads the server state.
jest.mock("../../../parental-consent/ParentalConsentBanner", () => ({
  ParentalConsentBanner: () => null,
}));
jest.mock("../../../../components/NotificationBell", () => ({
  NotificationBell: () => {
    const { View } = require("react-native");
    return <View testID="notification-bell" />;
  },
}));
jest.mock("../../components/SwipeableLicenseCard", () => ({
  SwipeableLicenseCard: ({
    children,
    enabled,
  }: {
    children: React.ReactNode;
    enabled: boolean;
  }) => {
    const { View } = require("react-native");
    return (
      <View testID={`swipeable-wdsf-${enabled ? "enabled" : "disabled"}`}>
        {children}
      </View>
    );
  },
}));

// Mock Hooks
jest.mock("../../hooks/useLicenseLogic", () => ({
  useLicenseLogic: jest.fn(),
}));
const mockEntryQrBatch = jest.fn((_enabled: boolean): unknown => null);
jest.mock("../../hooks/useEntryQrBatch", () => ({
  useEntryQrBatch: (enabled: boolean) => mockEntryQrBatch(enabled),
}));
jest.mock("../../components/LicenseClaimBanner", () => ({
  LicenseClaimBanner: () => {
    const { View } = require("react-native");
    return <View testID="license-claim-banner" />;
  },
}));
const mockRenewalPending = jest.fn(() => false);
jest.mock("../../hooks/useRenewalPending", () => ({
  useRenewalPending: () => mockRenewalPending(),
}));

// Inline mock for ThemeContext to ensure stability
jest.mock("../../../../context/ThemeContext", () => ({
  useTheme: jest.fn(),
  ThemeProvider: ({ children }: { children: React.ReactNode }) => children,
}));

// Mock Navigation
jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useNavigation: () =>
    require("../../../../__tests__/mocks/mockNavigation").mockNavigation,
}));

// Mock Child Components to simplify test
jest.mock("react-native-qrcode-svg", () => "QRCode");
jest.mock("../../components/LicenseCard", () => ({
  LicenseCard: (props: {
    testID?: string;
    onShowQr?: () => void;
    onOptions?: () => void;
    variant?: "license" | "account";
  }) => {
    const { Text } = require("react-native");
    return (
      <Text testID={props.testID} onPress={props.onShowQr}>
        {props.testID}
        {props.onShowQr ? <Text testID={`${props.testID}-show-qr`} /> : null}
        {props.variant === "account" ? (
          <Text testID={`${props.testID}-account-variant`} />
        ) : null}
        {props.onOptions ? (
          <Text testID={`${props.testID}-options`} onPress={props.onOptions}>
            ...
          </Text>
        ) : null}
      </Text>
    );
  },
  LicenseUser: {},
  LicenseType: {},
}));

jest.mock("../../components/AddToAppleWalletButton", () => ({
  AddToAppleWalletButton: (props: {
    license: { licenseNumber: string };
    servedFromSnapshot: boolean;
  }) => {
    const { Text } = require("react-native");
    return (
      <Text testID="apple-wallet-slot">
        {`${props.license.licenseNumber}:${String(props.servedFromSnapshot)}`}
      </Text>
    );
  },
}));

jest.mock("../../components/AddToGoogleWalletButton", () => ({
  AddToGoogleWalletButton: () => null,
}));

// Mock Reanimated & Gesture Handler
jest.mock("react-native-reanimated", () =>
  require("../../../../__tests__/mocks/mockReanimated"),
);
jest.mock("react-native-gesture-handler", () =>
  require("../../../../__tests__/mocks/mockGestureHandler"),
);

describe("LicenseScreen Integration", () => {
  const mockState = {
    loadingPdf: false,
    showQr: false,
    activeQrData: null,
    photoUri: "test-uri",
    activeCardIndex: 0,
    showWdsf: false,
    wdsfModalVisible: false,
    verifyingWdsf: false,
    wdsfError: null,
    role: "LICENSEE",
    listItems: [],
    pullY: { value: 0 },
    pullGesture: {},
  };

  const mockActions = {
    setWdsfModalVisible: jest.fn(),
    setShowQr: jest.fn(),
    handleCardPress: jest.fn(),
    handleShowQr: jest.fn(),
    generateAndSharePdf: jest.fn().mockResolvedValue(undefined),
    handleVerifyWdsf: jest.fn().mockResolvedValue(undefined),
    handleRemoveWdsfWithConfirm: jest.fn().mockResolvedValue(undefined),
    handleAddWdsf: jest.fn(),
  };

  // Inline mockTheme for stability
  const mockTheme = {
    theme: {
      background: "#ffffff",
      surface: "#f2f2f2",
      text: "#111111",
      textSecondary: "#666666",
      primary: "#3b82f6",
      secondary: "#E0E0E0",
      border: "#e5e7eb",
      danger: "#ef4444",
      dangerText: "#b91c1c",
      success: "#22c55e",
      successText: "#15803d",
      warning: "#f59e0b",
      info: "#3b82f6",
      colors: {
        primary: "#3b82f6",
        background: "#ffffff",
        surface: "#f2f2f2",
        text: "#111111",
        textSecondary: "#666666",
        border: "#e5e7eb",
        error: "#ef4444",
        success: "#22c55e",
        warning: "#f59e0b",
        info: "#3b82f6",
        card: "#ffffff",
        notification: "#ef4444",
        ffdBlue: "#0055a4",
        slate100: "#F1F5F9",
        slate800: "#1E293B",
        slate500: "#64748B",
        slate400: "#94A3B8",
        ffdCyan: "#00AEEF",
      },
      spacing: { s: 4, m: 8, l: 16, xl: 24, xs: 2, xxl: 32 },
      roundness: 8,
      textVariants: {
        h1: { fontSize: 24 },
        h2: { fontSize: 20 },
        body: { fontSize: 16 },
        caption: { fontSize: 12 },
        button: { fontSize: 14 },
      },
      animation: {
        scale: 1,
      },
      statusBarStyle: "dark-content",
    },
    isDark: false,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockRenewalPending.mockReturnValue(false);

    (useTheme as jest.Mock).mockImplementation(() => ({
      theme: mockTheme.theme,
      isDark: false,
    }));
  });

  it("renders User Licenses correctly", async () => {
    const userItems = [
      {
        type: "FFD",
        data: { firstName: "John", lastName: "Doe", licenseNumber: "123" },
      },
      { type: "ADD_WDSF", data: null },
    ];

    (useLicenseLogic as jest.Mock).mockReturnValue({
      state: { ...mockState, listItems: userItems },
      actions: mockActions,
    });

    const { getByTestId } = await render(<LicenseScreen />);

    expect(getByTestId("license-screen-scroll-view")).toBeTruthy();
    expect(getByTestId("license-screen-card-FFD")).toBeTruthy();
    expect(getByTestId("license-screen-add-wdsf-card")).toBeTruthy();
  });

  it("asks for the attestation when no licence is linked (#987)", async () => {
    (useLicenseLogic as jest.Mock).mockReturnValue({
      state: {
        ...mockState,
        role: "LICENSEE",
        listItems: [],
        awaitsLicence: true,
      },
      actions: mockActions,
    });

    const { getByTestId, queryByTestId } = await render(<LicenseScreen />);

    expect(getByTestId("license-claim-banner")).toBeTruthy();
    expect(queryByTestId("license-unavailable")).toBeNull();
    expect(queryByTestId("license-beta-notice")).toBeNull();
    expect(queryByTestId("apple-wallet-slot")).toBeNull();
  });

  it("says a renewal request is being checked (#268)", async () => {
    mockRenewalPending.mockReturnValue(true);
    (useLicenseLogic as jest.Mock).mockReturnValue({
      state: {
        ...mockState,
        listItems: [{ type: "FFD", data: { licenseNumber: "123" } }],
      },
      actions: mockActions,
    });

    const { getByText } = await render(<LicenseScreen />);

    expect(
      getByText("Demande de renouvellement en cours de vérification"),
    ).toBeTruthy();
  });

  it("opens the QR modal with the server-signed QR as-is (#168)", async () => {
    const qrCode = '{"v":1,"id":"123","exp":"2026-08-31","sig":"abc"}';
    (useLicenseLogic as jest.Mock).mockReturnValue({
      state: {
        ...mockState,
        listItems: [
          {
            type: "FFD",
            data: {
              firstName: "John",
              lastName: "Doe",
              licenseNumber: "123",
              qrCode,
            },
          },
        ],
      },
      actions: mockActions,
    });

    const { getByTestId } = await render(<LicenseScreen />);
    await fireEvent.press(getByTestId("license-card-FFD"));

    expect(mockActions.handleShowQr).toHaveBeenCalledWith(qrCode);
  });

  it("falls back to the legacy QR content without a signed QR", async () => {
    (useLicenseLogic as jest.Mock).mockReturnValue({
      state: {
        ...mockState,
        listItems: [
          {
            type: "FFD",
            data: { firstName: "John", lastName: "Doe", licenseNumber: "123" },
          },
        ],
      },
      actions: mockActions,
    });

    const { getByTestId } = await render(<LicenseScreen />);
    await fireEvent.press(getByTestId("license-card-FFD"));

    const shown = mockActions.handleShowQr.mock.calls[0][0] as string;
    expect(JSON.parse(shown)).toEqual({
      id: "123",
      name: "Doe John",
      valid: true,
      type: "FFD",
    });
  });

  it("renders Guest Mode correctly", async () => {
    const guestItems = [{ type: "GUEST", data: null }];
    (useLicenseLogic as jest.Mock).mockReturnValue({
      state: { ...mockState, listItems: guestItems, role: "GUEST" },
      actions: mockActions,
    });

    const { getByTestId, getByText, queryByTestId } = await render(
      <LicenseScreen />,
    );

    expect(getByTestId("license-screen-guest-card")).toBeTruthy();
    expect(getByText("Mode Invité")).toBeTruthy();
    // No license displayed for a guest → no beta license notice.
    expect(queryByTestId("license-beta-notice")).toBeNull();
  });

  it("handles WDSF Add interactions", async () => {
    const userItems = [
      { type: "FFD", data: {} },
      { type: "ADD_WDSF", data: null },
    ];
    (useLicenseLogic as jest.Mock).mockReturnValue({
      state: { ...mockState, listItems: userItems },
      actions: mockActions,
    });

    const { getByTestId } = await render(<LicenseScreen />);

    const addCard = getByTestId("license-screen-add-wdsf-card");
    await fireEvent.press(addCard);

    expect(mockActions.handleAddWdsf).toHaveBeenCalled();
  });

  it("shows WDSF Entry Modal when visible", async () => {
    (useLicenseLogic as jest.Mock).mockReturnValue({
      state: { ...mockState, wdsfModalVisible: true },
      actions: mockActions,
    });

    const { getByTestId } = await render(<LicenseScreen />);

    expect(getByTestId("wdsf-modal-input")).toBeTruthy();

    await fireEvent.changeText(getByTestId("wdsf-modal-input"), "123456");
    await fireEvent.press(getByTestId("wdsf-modal-verify-button"));

    expect(mockActions.handleVerifyWdsf).toHaveBeenCalledWith("123456");
  });

  it("triggers PDF share on header button press", async () => {
    (useLicenseLogic as jest.Mock).mockReturnValue({
      state: {
        ...mockState,
        listItems: [{ type: "FFD", data: { licenseNumber: "123" } }],
      },
      actions: mockActions,
    });

    const { getByTestId } = await render(<LicenseScreen />);

    const shareBtn = getByTestId("license-screen-share-button");
    await fireEvent.press(shareBtn);

    expect(mockActions.generateAndSharePdf).toHaveBeenCalled();
  });

  it("displays QR Code for FFD license", async () => {
    (useLicenseLogic as jest.Mock).mockReturnValue({
      state: {
        ...mockState,
        showQr: true,
        activeQrData: { type: "FFD", id: "123" },
      },
      actions: mockActions,
    });

    const { getByTestId } = await render(<LicenseScreen />);
    expect(getByTestId("qr-code-modal")).toBeTruthy();
  });

  describe("rotating entry QR (#24)", () => {
    const batchFor = (number: string) => {
      const firstStep = Math.floor(Date.now() / 30_000) - 1;
      return {
        version: 3,
        keyId: "b3N-LHLYjEQ",
        licenseId: "lic-1",
        number,
        holderName: "DOE John",
        stepSeconds: 30,
        toleranceSteps: 1,
        firstStep,
        signatures: Array.from({ length: 10 }, () => "s".repeat(86)),
        coversUntil: new Date((firstStep + 10) * 30_000).toISOString(),
      };
    };
    const showFfdQr = () =>
      (useLicenseLogic as jest.Mock).mockReturnValue({
        state: {
          ...mockState,
          showQr: true,
          activeQrData: { type: "FFD", id: "123" },
        },
        actions: mockActions,
      });

    afterEach(() => {
      mockEntryQrBatch.mockReturnValue(null);
    });

    it("shows the rotating QR of the FFD licence in the modal", async () => {
      showFfdQr();
      mockEntryQrBatch.mockReturnValue(batchFor("123"));
      const { getByTestId } = await render(<LicenseScreen />);
      expect(getByTestId("entry-qr-countdown")).toBeTruthy();
    });

    it("keeps the static QR when the batch is for another number", async () => {
      showFfdQr();
      mockEntryQrBatch.mockReturnValue(batchFor("999"));
      const { queryByTestId } = await render(<LicenseScreen />);
      expect(queryByTestId("entry-qr-countdown")).toBeNull();
    });
  });

  it("closes QR Code modal", async () => {
    (useLicenseLogic as jest.Mock).mockReturnValue({
      state: {
        ...mockState,
        showQr: true,
        activeQrData: { type: "FFD", id: "123" },
      },
      actions: mockActions,
    });

    const { getByTestId } = await render(<LicenseScreen />);
    await fireEvent.press(getByTestId("qr-modal-close-button"));
    expect(mockActions.setShowQr).toHaveBeenCalledWith(false);
  });

  it("renders Staff Card correctly", async () => {
    const staffItems = [
      {
        type: "STAFF",
        data: { firstName: "Staff", lastName: "Member", licenseNumber: "S1" },
      },
    ];
    (useLicenseLogic as jest.Mock).mockReturnValue({
      state: { ...mockState, listItems: staffItems, role: "STAFF" },
      actions: mockActions,
    });

    const { getByTestId } = await render(<LicenseScreen />);
    expect(getByTestId("license-screen-staff-card")).toBeTruthy();
  });

  it("shows the account card and the FFD licence with its Wallet pass in the Staff space (#248)", async () => {
    (useLicenseLogic as jest.Mock).mockReturnValue({
      state: {
        ...mockState,
        role: "STAFF",
        listItems: [
          {
            type: "STAFF",
            data: {
              firstName: "Marie",
              lastName: "Curie",
              licenseNumber: "",
              type: "STAFF / ORGANISATEUR",
            },
          },
          {
            type: "FFD",
            data: {
              firstName: "Marie",
              lastName: "Curie",
              licenseNumber: "FFD-42",
              qrCode: "signed-qr",
              appleWalletAvailable: true,
            },
          },
        ],
      },
      actions: mockActions,
    });

    const { getByTestId, queryByTestId } = await render(<LicenseScreen />);

    expect(getByTestId("license-screen-staff-card")).toBeTruthy();
    expect(getByTestId("license-screen-card-FFD")).toBeTruthy();
    expect(getByTestId("apple-wallet-slot").props.children).toBe(
      "FFD-42:false",
    );
    // No pull-to-add WDSF card in the Staff space.
    expect(queryByTestId("license-screen-add-wdsf-card")).toBeNull();
  });

  describe("STAFF/CLUB account without a licence (#234)", () => {
    const accountCard = {
      type: "STAFF",
      data: {
        firstName: "Paul",
        lastName: "Staff",
        licenseNumber: "",
        type: "STAFF / ORGANISATEUR",
      },
    };

    it.each(["STAFF", "CLUB"])(
      "offers no licence PDF, QR nor Wallet pass in the %s space",
      async (role) => {
        (useLicenseLogic as jest.Mock).mockReturnValue({
          state: { ...mockState, role, listItems: [accountCard] },
          actions: mockActions,
        });

        const { getByTestId, queryByTestId } = await render(<LicenseScreen />);
        expect(getByTestId("license-screen-staff-card")).toBeTruthy();
        expect(queryByTestId("license-screen-share-button")).toBeNull();
        expect(queryByTestId("license-card-0-show-qr")).toBeNull();
        expect(queryByTestId("apple-wallet-slot")).toBeNull();
      },
    );

    it("offline, says the card (not a licence) was saved", async () => {
      (useLicenseLogic as jest.Mock).mockReturnValue({
        state: {
          ...mockState,
          role: "STAFF",
          offlineSince: "2026-10-01T10:00:00.000Z",
          listItems: [accountCard],
        },
        actions: mockActions,
      });

      const { getByText, queryByText } = await render(<LicenseScreen />);
      expect(getByText(/Hors ligne — carte enregistrée le/)).toBeTruthy();
      expect(queryByText(/licence enregistrée/)).toBeNull();
    });

    it("names the account card behind the licence for screen readers", async () => {
      (useLicenseLogic as jest.Mock).mockReturnValue({
        state: {
          ...mockState,
          role: "STAFF",
          activeCardIndex: 1,
          listItems: [
            accountCard,
            { type: "FFD", data: { licenseNumber: "FFD-42" } },
          ],
        },
        actions: mockActions,
      });

      const { getByLabelText } = await render(<LicenseScreen />);
      expect(getByLabelText("Carte du compte")).toBeTruthy();
    });
  });

  it("brings the Staff card forward, without a number row nor a QR (#234)", async () => {
    const staffItems = [
      {
        type: "STAFF",
        data: {
          firstName: "Marie",
          lastName: "Curie",
          licenseNumber: "",
          birthDate: "",
          validUntil: "",
          status: "Permanente",
          type: "STAFF / ORGANISATEUR",
        },
      },
    ];
    (useLicenseLogic as jest.Mock).mockReturnValue({
      state: { ...mockState, listItems: staffItems, role: "STAFF" },
      actions: mockActions,
    });

    const { getByTestId } = await render(<LicenseScreen />);
    await fireEvent.press(getByTestId("license-screen-staff-card"));
    expect(mockActions.handleCardPress).toHaveBeenCalledWith(0);

    // The card gets no QR handler: pressing it never opens a QR.
    await fireEvent.press(getByTestId("license-card-0"));
    expect(mockActions.handleShowQr).not.toHaveBeenCalled();
  });

  it.each(["STAFF", "CLUB"])(
    "never shows the federation logo on the %s account card (#312)",
    async (role) => {
      (useLicenseLogic as jest.Mock).mockReturnValue({
        state: {
          ...mockState,
          role,
          listItems: [
            {
              type: "STAFF",
              data: {
                firstName: "",
                lastName: "Danse Passion Nantes",
                licenseNumber: "",
                validUntil: "",
                type: role,
              },
            },
          ],
        },
        actions: mockActions,
      });

      const { getByTestId } = await render(<LicenseScreen />);
      // The account variant swaps the federation logo for FFD Connect's
      // icon (rendering covered in LicenseCard.test.tsx).
      expect(getByTestId("license-card-0-account-variant")).toBeTruthy();
    },
  );

  it("keeps the licence variant (federation logo) on an FFD licence (#312)", async () => {
    (useLicenseLogic as jest.Mock).mockReturnValue({
      state: {
        ...mockState,
        listItems: [
          {
            type: "FFD",
            data: { firstName: "John", lastName: "Doe", licenseNumber: "1" },
          },
        ],
      },
      actions: mockActions,
    });

    const { getByTestId, queryByTestId } = await render(<LicenseScreen />);
    expect(getByTestId("license-card-FFD")).toBeTruthy();
    expect(queryByTestId("license-card-FFD-account-variant")).toBeNull();
  });

  it("handles card press", async () => {
    const userItems = [{ type: "FFD", data: { licenseNumber: "123" } }];
    (useLicenseLogic as jest.Mock).mockReturnValue({
      state: { ...mockState, listItems: userItems },
      actions: mockActions,
    });

    const { getByTestId } = await render(<LicenseScreen />);
    await fireEvent.press(getByTestId("license-screen-card-FFD"));
    expect(mockActions.handleCardPress).toHaveBeenCalledWith(0);
  });

  it("handles QR modal overlay and close button press", async () => {
    (useLicenseLogic as jest.Mock).mockReturnValue({
      state: {
        ...mockState,
        showQr: true,
        activeQrData: { type: "FFD", id: "123" },
      },
      actions: mockActions,
    });

    const { getByTestId } = await render(<LicenseScreen />);

    // a11y (#356): the overlay is a sibling of the QR card, not its wrapper.
    // The card is accessibilityViewIsModal (#22): screen readers — and RNTL
    // queries — skip the overlay, the visible "Fermer" button closes it.
    expectSiblingBackdrop(
      getByTestId("qr-modal-overlay", { includeHiddenElements: true }),
      getByTestId("qr-modal-card"),
    );

    await fireEvent.press(
      getByTestId("qr-modal-overlay", { includeHiddenElements: true }),
    );
    expect(mockActions.setShowQr).toHaveBeenCalledWith(false);

    await fireEvent.press(getByTestId("qr-modal-close-button"));
    expect(mockActions.setShowQr).toHaveBeenCalledWith(false);
  });

  it("closes WDSF modal", async () => {
    (useLicenseLogic as jest.Mock).mockReturnValue({
      state: { ...mockState, wdsfModalVisible: true },
      actions: mockActions,
    });

    const { queryByText } = await render(<LicenseScreen />);

    await waitFor(() => {
      expect(queryByText("Ajouter une licence WDSF")).toBeTruthy();
    });
  });

  it("handles WDSF license removal", async () => {
    const userItems = [{ type: "WDSF", data: { id: "WDSF-1" } }];
    (useLicenseLogic as jest.Mock).mockReturnValue({
      state: { ...mockState, listItems: userItems },
      actions: mockActions,
    });

    const { getByTestId } = await render(<LicenseScreen />);
    await fireEvent.press(getByTestId("license-screen-card-WDSF"));
    expect(mockActions.handleCardPress).toHaveBeenCalledWith(0);
  });
  describe("beta UX fixes", () => {
    const dualItems = [
      {
        type: "FFD",
        data: { firstName: "John", lastName: "Doe", licenseNumber: "123" },
      },
      {
        type: "WDSF",
        data: { firstName: "John", lastName: "Doe", licenseNumber: "1000" },
      },
    ];

    /** testIDs in render (document) order. */
    const collectTestIds = (
      node: ReactTestRendererJSON | ReactTestRendererJSON[] | null,
      acc: string[] = [],
    ): string[] => {
      if (!node) return acc;
      if (Array.isArray(node)) {
        node.forEach((child) => collectTestIds(child, acc));
        return acc;
      }
      const testID = node.props.testID as unknown;
      if (typeof testID === "string") acc.push(testID);
      (node.children ?? []).forEach((child) => {
        if (typeof child !== "string") collectTestIds(child, acc);
      });
      return acc;
    };

    it("puts the export button before the notification bell", async () => {
      (useLicenseLogic as jest.Mock).mockReturnValue({
        state: {
          ...mockState,
          listItems: [{ type: "FFD", data: { licenseNumber: "123" } }],
        },
        actions: mockActions,
      });

      const { toJSON } = await render(<LicenseScreen />);
      const ids = collectTestIds(toJSON());

      const shareIdx = ids.indexOf("license-screen-share-button");
      const bellIdx = ids.indexOf("notification-bell");
      expect(shareIdx).toBeGreaterThanOrEqual(0);
      expect(bellIdx).toBeGreaterThan(shareIdx);
    });

    it("reserves bottom space for the floating tab bar", async () => {
      (useLicenseLogic as jest.Mock).mockReturnValue({
        state: { ...mockState },
        actions: mockActions,
      });

      const { getByTestId } = await render(<LicenseScreen />);
      const contentStyle = StyleSheet.flatten(
        getByTestId("license-screen-scroll-view").props
          .contentContainerStyle as object,
      ) as { paddingBottom?: number };

      // Tab bar pill (70) + its bottom gap (20 without insets) must fit.
      expect(contentStyle.paddingBottom).toBeGreaterThanOrEqual(90);
    });

    it("sizes the wallet from the measured cards: peek + front card", async () => {
      (useLicenseLogic as jest.Mock).mockReturnValue({
        state: { ...mockState, showWdsf: true, listItems: dualItems },
        actions: mockActions,
      });

      const { getByTestId } = await render(<LicenseScreen />);
      const layout = (height: number) => ({
        nativeEvent: { layout: { x: 0, y: 0, width: 335, height } },
      });
      await fireEvent(
        getByTestId("license-screen-card-FFD"),
        "layout",
        layout(320),
      );
      await fireEvent(
        getByTestId("license-screen-card-WDSF"),
        "layout",
        layout(300),
      );

      const walletStyle = StyleSheet.flatten(
        getByTestId("license-screen-wallet").props.style as object,
      ) as { minHeight?: number; height?: number };

      // No fixed minimum that would push the content under the tab bar: the
      // stack is the peeking header of the WDSF card + the front FFD card.
      expect(walletStyle.minHeight).toBeUndefined();
      expect(walletStyle.height).toBe(STACKED_CARD_PEEK + 320);
    });
  });

  describe("stacked wallet with FFD + WDSF", () => {
    const dualItems = [
      {
        type: "FFD",
        data: { firstName: "John", lastName: "Doe", licenseNumber: "123" },
      },
      {
        type: "WDSF",
        data: { firstName: "John", lastName: "Doe", licenseNumber: "1000" },
      },
    ];

    const renderDual = async (activeCardIndex: number) => {
      (useLicenseLogic as jest.Mock).mockReturnValue({
        state: {
          ...mockState,
          showWdsf: true,
          listItems: dualItems,
          activeCardIndex,
        },
        actions: mockActions,
      });
      return render(<LicenseScreen />);
    };

    it("stacks both cards in the wallet, without a type switch", async () => {
      const { getByTestId, queryByTestId } = await renderDual(0);

      expect(queryByTestId("license-screen-type-switch")).toBeNull();
      expect(getByTestId("license-screen-wallet")).toBeTruthy();
      expect(getByTestId("license-screen-card-FFD")).toBeTruthy();
      expect(getByTestId("license-screen-card-WDSF")).toBeTruthy();
    });

    it("renders the card behind in full, as one labelled button", async () => {
      const { getByTestId, getByLabelText } = await renderDual(0);

      // Both cards are full cards (no compact variant): bringing one forward
      // only moves it, it never changes its size.
      expect(getByTestId("license-card-FFD")).toBeTruthy();
      expect(
        getByTestId("license-card-WDSF", { includeHiddenElements: true }),
      ).toBeTruthy();
      // The WDSF card behind is a single button that brings it forward; its
      // content is hidden from screen readers and from touches.
      const backCard = getByLabelText("Licence WDSF");
      expect(backCard.props.accessibilityHint).toBe(
        "Affiche cette carte au premier plan",
      );
      // Swipe-to-remove only works on the active WDSF card.
      expect(
        getByTestId("swipeable-wdsf-disabled", { includeHiddenElements: true }),
      ).toBeTruthy();
    });

    it("brings the WDSF card forward when tapped", async () => {
      const { getByTestId } = await renderDual(0);

      await fireEvent.press(getByTestId("license-screen-card-WDSF"));
      expect(mockActions.handleCardPress).toHaveBeenCalledWith(1);
    });

    it("brings the WDSF card forward with swipe-to-remove and its menu", async () => {
      const { getByTestId, getByLabelText, queryByLabelText } =
        await renderDual(1);

      // The FFD card is now the one behind; the WDSF card is not a button.
      expect(getByLabelText("Licence FFD")).toBeTruthy();
      expect(queryByLabelText("Licence WDSF")).toBeNull();
      expect(getByTestId("swipeable-wdsf-enabled")).toBeTruthy();

      await fireEvent.press(getByTestId("license-card-WDSF-options"));
      expect(mockActions.handleRemoveWdsfWithConfirm).toHaveBeenCalled();

      await fireEvent.press(getByTestId("license-screen-card-FFD"));
      expect(mockActions.handleCardPress).toHaveBeenCalledWith(0);
    });

    it("offers the pull-to-add card when there is no WDSF license", async () => {
      (useLicenseLogic as jest.Mock).mockReturnValue({
        state: {
          ...mockState,
          listItems: [dualItems[0], { type: "ADD_WDSF", data: null }],
        },
        actions: mockActions,
      });

      const { getByTestId } = await render(<LicenseScreen />);
      await fireEvent.press(getByTestId("license-screen-add-wdsf-card"));
      expect(mockActions.handleAddWdsf).toHaveBeenCalled();
    });
  });

  describe("Apple Wallet button (#163)", () => {
    const ffd = {
      type: "FFD",
      data: { firstName: "John", lastName: "Doe", licenseNumber: "123" },
    };
    const wdsf = {
      type: "WDSF",
      data: { firstName: "John", lastName: "Doe", licenseNumber: "MIN-1" },
    };

    it("is placed under the FFD license with the snapshot flag", async () => {
      (useLicenseLogic as jest.Mock).mockReturnValue({
        state: {
          ...mockState,
          offlineSince: "2026-10-01T10:00:00.000Z",
          listItems: [ffd, { type: "ADD_WDSF", data: null }],
        },
        actions: mockActions,
      });

      const { getByTestId } = await render(<LicenseScreen />);
      expect(getByTestId("apple-wallet-slot").props.children).toBe("123:true");
    });

    it("is preceded by the beta notice (license not accepted at competitions)", async () => {
      (useLicenseLogic as jest.Mock).mockReturnValue({
        state: { ...mockState, listItems: [ffd] },
        actions: mockActions,
      });

      const { getByText, toJSON } = await render(<LicenseScreen />);
      expect(getByText(BETA_NOTICES.license.message)).toBeTruthy();

      const tree = JSON.stringify(toJSON());
      const noticeAt = tree.indexOf('"license-beta-notice"');
      const walletAt = tree.indexOf('"apple-wallet-slot"');
      expect(noticeAt).toBeGreaterThan(-1);
      expect(walletAt).toBeGreaterThan(noticeAt);
    });

    it("is absent without an FFD license (guest)", async () => {
      (useLicenseLogic as jest.Mock).mockReturnValue({
        state: {
          ...mockState,
          role: "GUEST",
          listItems: [{ type: "GUEST", data: null }],
        },
        actions: mockActions,
      });

      const { queryByTestId } = await render(<LicenseScreen />);
      expect(queryByTestId("apple-wallet-slot")).toBeNull();
    });

    describe("during a support access (#759)", () => {
      // The screen is still mounted here (RNTL cleanup runs after this hook)
      // and subscribes to the auth store: reset it inside act.
      afterEach(async () => {
        await act(async () => {
          useAuthStore.setState({ impersonating: false });
        });
      });

      it("shows neither the Wallet button nor the licence QR", async () => {
        useAuthStore.setState({ impersonating: true });
        (useLicenseLogic as jest.Mock).mockReturnValue({
          state: { ...mockState, listItems: [ffd] },
          actions: mockActions,
        });

        const { queryByTestId, getByTestId } = await render(<LicenseScreen />);
        expect(getByTestId("license-card-FFD")).toBeTruthy();
        expect(queryByTestId("license-card-FFD-show-qr")).toBeNull();
        expect(queryByTestId("apple-wallet-slot")).toBeNull();
      });

      it("shows no QR on the WDSF card either", async () => {
        useAuthStore.setState({ impersonating: true });
        (useLicenseLogic as jest.Mock).mockReturnValue({
          state: {
            ...mockState,
            showWdsf: true,
            activeCardIndex: 1,
            listItems: [ffd, wdsf],
          },
          actions: mockActions,
        });

        const { queryByTestId } = await render(<LicenseScreen />);
        expect(
          queryByTestId("license-card-WDSF", { includeHiddenElements: true }),
        ).toBeTruthy();
        expect(
          queryByTestId("license-card-WDSF-show-qr", {
            includeHiddenElements: true,
          }),
        ).toBeNull();
      });

      it("keeps both for the licensee themself", async () => {
        (useLicenseLogic as jest.Mock).mockReturnValue({
          state: { ...mockState, listItems: [ffd] },
          actions: mockActions,
        });

        const { getByTestId } = await render(<LicenseScreen />);
        expect(getByTestId("license-card-FFD-show-qr")).toBeTruthy();
        expect(getByTestId("apple-wallet-slot")).toBeTruthy();
      });
    });

    it("is hidden while the WDSF card is the active one of the stack", async () => {
      (useLicenseLogic as jest.Mock).mockReturnValue({
        state: {
          ...mockState,
          offlineSince: null,
          showWdsf: true,
          activeCardIndex: 1,
          listItems: [ffd, wdsf],
        },
        actions: mockActions,
      });
      const { queryByTestId } = await render(<LicenseScreen />);
      expect(queryByTestId("apple-wallet-slot")).toBeNull();
    });

    it("shows it while the FFD card is the active one of two", async () => {
      (useLicenseLogic as jest.Mock).mockReturnValue({
        state: {
          ...mockState,
          offlineSince: null,
          showWdsf: true,
          activeCardIndex: 0,
          listItems: [ffd, wdsf],
        },
        actions: mockActions,
      });
      const { getByTestId } = await render(<LicenseScreen />);
      expect(getByTestId("apple-wallet-slot").props.children).toBe("123:false");
    });
  });

  describe("licence indisponible hors ligne", () => {
    it("shows an explicit empty state instead of an empty wallet", async () => {
      (useLicenseLogic as jest.Mock).mockReturnValue({
        state: {
          ...mockState,
          licenseUnavailable: true,
          licenseUnavailableReason: "offline",
          showWdsf: true,
          listItems: [],
        },
        actions: mockActions,
      });

      const { getByTestId, getByText } = await render(<LicenseScreen />);
      expect(getByTestId("license-unavailable")).toBeTruthy();
      expect(getByText("Licence indisponible")).toBeTruthy();
      expect(getByText(/Connectez-vous à internet/)).toBeTruthy();
    });

    it("uses a neutral 'try again later' wording when the load failed online", async () => {
      (useLicenseLogic as jest.Mock).mockReturnValue({
        state: {
          ...mockState,
          licenseUnavailable: true,
          licenseUnavailableReason: "error",
          listItems: [],
        },
        actions: mockActions,
      });

      const { getByTestId, getByText, queryByText } = await render(
        <LicenseScreen />,
      );
      expect(getByTestId("license-unavailable")).toBeTruthy();
      expect(getByText(/Réessayez plus tard/)).toBeTruthy();
      expect(queryByText(/Connectez-vous à internet/)).toBeNull();
    });

    it.each(["STAFF", "CLUB"])(
      "is not shown to the %s space (placeholder card only)",
      async (role) => {
        (useLicenseLogic as jest.Mock).mockReturnValue({
          state: {
            ...mockState,
            role,
            licenseUnavailable: true,
            licenseUnavailableReason: "offline",
            listItems: [],
          },
          actions: mockActions,
        });

        const { queryByTestId } = await render(<LicenseScreen />);
        expect(queryByTestId("license-unavailable")).toBeNull();
      },
    );

    it("is hidden as soon as an FFD license is shown", async () => {
      (useLicenseLogic as jest.Mock).mockReturnValue({
        state: {
          ...mockState,
          licenseUnavailable: true,
          listItems: [
            {
              type: "FFD",
              data: { firstName: "John", lastName: "Doe", licenseNumber: "1" },
            },
          ],
        },
        actions: mockActions,
      });

      const { queryByTestId } = await render(<LicenseScreen />);
      expect(queryByTestId("license-unavailable")).toBeNull();
    });
  });

  describe("season and offline validity (#211)", () => {
    const renderOffline = async (validUntilRaw?: string) => {
      (useLicenseLogic as jest.Mock).mockReturnValue({
        state: {
          ...mockState,
          offlineSince: "2026-10-01T10:00:00.000Z",
          listItems: [
            {
              type: "FFD",
              data: {
                firstName: "John",
                lastName: "Doe",
                licenseNumber: "1",
                validUntilRaw,
              },
            },
          ],
        },
        actions: mockActions,
      });
      const { getByTestId, queryByText } = await render(<LicenseScreen />);
      // The colour never carries the validity alone (#22).
      const spoken = validUntilRaw
        ? validUntilRaw < "2026"
          ? /licence expirée/
          : /licence valide/
        : null;
      if (spoken) expect(queryByText(spoken)).toBeTruthy();
      else expect(queryByText(/licence (valide|expirée)/)).toBeNull();
      return (
        StyleSheet.flatten(getByTestId("license-offline-dot").props.style) as {
          backgroundColor?: string;
        }
      ).backgroundColor;
    };

    it.each([
      [new Date(2026, 9, 10, 12, 0), "Saison 2026-2027"],
      [new Date(2026, 7, 31, 12, 0), "Saison 2025-2026"],
    ])("shows the current FFD season on %s", async (now, label) => {
      jest.useFakeTimers({ now, doNotFake: ["nextTick", "setImmediate"] });
      try {
        (useLicenseLogic as jest.Mock).mockReturnValue({
          state: mockState,
          actions: mockActions,
        });
        const { getByText } = await render(<LicenseScreen />);
        expect(getByText(label)).toBeTruthy();
      } finally {
        jest.useRealTimers();
      }
    });

    it("uses a neutral offline dot when the expiry date is unknown", async () => {
      expect(await renderOffline(undefined)).toBe(
        mockTheme.theme.textSecondary,
      );
    });

    it("uses a red offline dot for an expired licence", async () => {
      expect(await renderOffline("2020-08-31")).toBe(
        mockTheme.theme.dangerText,
      );
    });

    it("uses a green offline dot for a valid licence", async () => {
      expect(await renderOffline("2999-08-31")).toBe(
        mockTheme.theme.successText,
      );
    });
  });
});

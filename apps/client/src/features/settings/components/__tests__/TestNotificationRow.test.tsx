import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";
import { notificationsControllerSendTestNotification } from "../../../../api/generated";
import { ThemeProvider, type AppTheme } from "../../../../context/ThemeContext";
import { ERROR_MESSAGES } from "../../../../constants/errorMessages";
import { registerDeviceTokenForPush } from "../../services/pushRegistration";
import { TestNotificationRow } from "../TestNotificationRow";

const mockGetAuthConfig = jest.fn();
const mockAuth = { getAuthConfig: mockGetAuthConfig };
jest.mock("../../../auth/context/AuthContext", () => ({
  useAuthRepository: () => mockAuth,
}));
jest.mock("../../services/pushRegistration", () => ({
  registerDeviceTokenForPush: jest.fn(),
}));
let mockGeneration = 2;
jest.mock("../../../../utils/sessionGeneration", () => ({
  currentSessionGeneration: () => mockGeneration,
  isSameSession: (startedIn: number) => startedIn === mockGeneration,
}));
jest.mock("../../../../api/generated", () => ({
  notificationsControllerSendTestNotification: jest.fn(),
}));

const mockSend = notificationsControllerSendTestNotification as jest.Mock;
const mockRegister = registerDeviceTokenForPush as jest.Mock;
const theme = {
  text: "#111",
  textSecondary: "#666",
  border: "#e0e0e0",
  primary: "#e30613",
  danger: "#e74c3c",
} as unknown as AppTheme;

const renderRow = () =>
  render(<TestNotificationRow theme={theme} />, { wrapper: ThemeProvider });

const BUTTON = "test-notification-button";
const OUTCOME = "test-notification-outcome";

describe("TestNotificationRow", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetAuthConfig.mockResolvedValue({ isLoggedIn: true });
    mockRegister.mockResolvedValue("registered");
    mockGeneration = 2;
  });

  it.each([
    ["sent", { sent: 1, failed: 0, pruned: 0 }, /Notification envoyée/],
    [
      "refused by the push service",
      { sent: 0, failed: 1, pruned: 0 },
      /échoué/,
    ],
    ["sent to a dead token", { sent: 0, failed: 0, pruned: 1 }, /échoué/],
    [
      "the server could not send",
      { sent: 0, failed: 0, pruned: 0 },
      /Le serveur n’a pas pu envoyer/,
    ],
  ])("tells the outcome of a push %s", async (_, data, message) => {
    mockSend.mockResolvedValue({ data, response: { status: 201 } });
    const { findByTestId } = await renderRow();

    await fireEvent.press(await findByTestId(BUTTON));

    expect(await findByTestId(OUTCOME)).toHaveTextContent(message);
  });

  it("registers this phone before asking for the push", async () => {
    const order: string[] = [];
    mockRegister.mockImplementationOnce(async () => {
      order.push("register");
      return "registered";
    });
    mockSend.mockImplementationOnce(async () => {
      order.push("send");
      return { data: { sent: 1, failed: 0, pruned: 0 } };
    });
    const { findByTestId } = await renderRow();

    await fireEvent.press(await findByTestId(BUTTON));
    await findByTestId(OUTCOME);

    expect(order).toEqual(["register", "send"]);
  });

  it("says so when the server cannot be reached", async () => {
    mockSend.mockRejectedValue(new TypeError("Network request failed"));
    const { findByTestId } = await renderRow();

    await fireEvent.press(await findByTestId(BUTTON));

    expect(await findByTestId(OUTCOME)).toHaveTextContent(
      ERROR_MESSAGES.NETWORK_ERROR,
    );
  });

  it.each([
    ["denied", /bloque les notifications/],
    ["failed", /n’a pas pu être enregistré/],
  ])("never claims success when this phone is %s", async (status, message) => {
    // The server may still know an old token of this phone, or another device.
    mockSend.mockResolvedValue({ data: { sent: 1, failed: 0, pruned: 0 } });
    mockRegister.mockResolvedValue(status);
    const { findByTestId } = await renderRow();

    await fireEvent.press(await findByTestId(BUTTON));

    expect(await findByTestId(OUTCOME)).toHaveTextContent(message);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it.each([
    [{ sent: 1, failed: 1, pruned: 0 }, /Une partie seulement/],
    [{ sent: 1, failed: 0, pruned: 1 }, /Notification envoyée/],
  ])("tells a mixed result %j apart", async (data, message) => {
    mockSend.mockResolvedValue({ data });
    const { findByTestId } = await renderRow();

    await fireEvent.press(await findByTestId(BUTTON));

    expect(await findByTestId(OUTCOME)).toHaveTextContent(message);
  });

  it("asks to wait past the limit of three per minute", async () => {
    mockSend.mockResolvedValue({
      error: { message: "Trop de demandes. Réessayez dans quelques minutes." },
      response: { status: 429 },
    });
    const { findByTestId } = await renderRow();

    await fireEvent.press(await findByTestId(BUTTON));

    expect(await findByTestId(OUTCOME)).toHaveTextContent(/une minute/);
  });

  it("sends nothing once the account changed", async () => {
    mockSend.mockResolvedValue({ data: { sent: 1, failed: 0, pruned: 0 } });
    mockRegister.mockImplementation(async () => {
      mockGeneration = 4;
      return "registered";
    });
    const { findByTestId, queryByTestId } = await renderRow();

    await fireEvent.press(await findByTestId(BUTTON));
    await waitFor(() => expect(mockRegister).toHaveBeenCalled());
    await act(async () => {});

    expect(mockSend).not.toHaveBeenCalled();
    expect(queryByTestId(OUTCOME)).toBeNull();
  });

  it.each([
    ["a support access", { impersonating: true }],
    ["a guest", { isGuest: true }],
    ["the store-review account", { isStoreReview: true }],
  ])("is hidden for %s", async (_, config) => {
    mockGetAuthConfig.mockResolvedValue({ isLoggedIn: true, ...config });
    const { queryByTestId } = await renderRow();
    await waitFor(() => expect(mockGetAuthConfig).toHaveBeenCalled());
    await act(async () => {});

    expect(queryByTestId(BUTTON)).toBeNull();
  });
});

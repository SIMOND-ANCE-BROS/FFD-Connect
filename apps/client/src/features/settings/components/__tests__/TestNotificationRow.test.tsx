import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";
import { notificationsControllerSendTestNotification } from "../../../../api/generated";
import { ThemeProvider, type AppTheme } from "../../../../context/ThemeContext";
import { registerDeviceTokenForPush } from "../../services/pushRegistration";
import { TestNotificationRow } from "../TestNotificationRow";

const mockGetAuthConfig = jest.fn();
const mockAuth = { getAuthConfig: mockGetAuthConfig };
jest.mock("../../../auth/context/AuthContext", () => ({
  useAuthRepository: () => mockAuth,
}));
jest.mock("../../services/pushRegistration", () => ({
  registerDeviceTokenForPush: jest.fn(() => Promise.resolve()),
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
      "without any registered phone",
      { sent: 0, failed: 0, pruned: 0 },
      /Autorisez les notifications/,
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
    const { findByTestId, queryByText } = await renderRow();

    await fireEvent.press(await findByTestId(BUTTON));

    await findByTestId(OUTCOME);
    expect(queryByText(/Network request failed|envoyée/)).toBeNull();
  });

  it("is hidden during a support access", async () => {
    mockGetAuthConfig.mockResolvedValue({
      isLoggedIn: true,
      impersonating: true,
    });
    const { queryByTestId } = await renderRow();
    await waitFor(() => expect(mockGetAuthConfig).toHaveBeenCalled());
    await act(async () => {});

    expect(queryByTestId(BUTTON)).toBeNull();
  });
});

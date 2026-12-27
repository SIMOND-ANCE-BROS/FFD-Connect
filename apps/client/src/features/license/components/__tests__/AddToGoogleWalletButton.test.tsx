import { fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { ThemeContext } from "../../../../context/ThemeContext";
import { useWalletPass } from "../../hooks/useWalletPass";
import {
  ADD_TO_GOOGLE_WALLET_LABEL,
  AddToGoogleWalletButton,
  GOOGLE_WALLET_OFFLINE_HINT,
  GOOGLE_WALLET_REFRESH_HINT,
} from "../AddToGoogleWalletButton";
import type { LicenseUser } from "../LicenseCard";

jest.mock("../../hooks/useWalletPass", () => ({ useWalletPass: jest.fn() }));

const themeMock = {
  theme: { primary: "#004fe3", textSecondary: "#666666", danger: "#EF4444" },
  isDark: false,
  toggleTheme: jest.fn(),
};

const mockHook = useWalletPass as jest.Mock;
const addToWallet = jest.fn().mockResolvedValue(undefined);
const license = { licenseNumber: "123456" } as LicenseUser;

const renderButton = async (state: Partial<Record<string, unknown>> = {}) => {
  mockHook.mockReturnValue({
    state: {
      visible: true,
      offline: false,
      loading: false,
      error: null,
      ...state,
    },
    addToWallet,
  });
  return await render(
    <ThemeContext.Provider value={themeMock as never}>
      <AddToGoogleWalletButton license={license} servedFromSnapshot={false} />
    </ThemeContext.Provider>,
  );
};

beforeEach(() => jest.clearAllMocks());

describe("AddToGoogleWalletButton", () => {
  it("renders nothing when the button does not apply", async () => {
    const { queryByTestId } = await renderButton({ visible: false });
    expect(queryByTestId("google-wallet-section")).toBeNull();
  });

  it("shows an accessible button that starts the Google flow", async () => {
    const { getByTestId, getByText } = await renderButton();
    const button = getByTestId("license-google-wallet-button");
    expect(button.props.accessibilityRole).toBe("button");
    expect(button.props.accessibilityLabel).toBe(ADD_TO_GOOGLE_WALLET_LABEL);
    expect(getByText(GOOGLE_WALLET_REFRESH_HINT)).toBeTruthy();

    await fireEvent.press(button);
    expect(addToWallet).toHaveBeenCalledTimes(1);
    expect(mockHook).toHaveBeenCalledWith("google", license, {
      servedFromSnapshot: false,
    });
  });

  it("is disabled and busy while loading", async () => {
    const { getByTestId } = await renderButton({ loading: true });
    const button = getByTestId("license-google-wallet-button");
    expect(button.props.accessibilityState).toEqual({
      disabled: true,
      busy: true,
    });
    expect(getByTestId("license-google-wallet-loading")).toBeTruthy();
    await fireEvent.press(button);
    expect(addToWallet).not.toHaveBeenCalled();
  });

  it("is disabled offline and says the e-licence still works", async () => {
    const { getByTestId, getByText } = await renderButton({
      offline: true,
      error: "stale error",
    });
    expect(getByText(GOOGLE_WALLET_OFFLINE_HINT)).toBeTruthy();
    await fireEvent.press(getByTestId("license-google-wallet-button"));
    expect(addToWallet).not.toHaveBeenCalled();
  });

  it("announces the error in place of the hint", async () => {
    const { getByTestId } = await renderButton({ error: "Indisponible." });
    const message = getByTestId("license-google-wallet-message");
    expect(message.props.children).toBe("Indisponible.");
    expect(message.props.accessibilityRole).toBe("alert");
  });
});

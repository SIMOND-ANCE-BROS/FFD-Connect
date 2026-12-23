import { fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { useLicenseClaim } from "../../hooks/useLicenseClaim";
import { LicenseClaimBanner } from "../LicenseClaimBanner";

jest.mock("../../hooks/useLicenseClaim", () => ({
  useLicenseClaim: jest.fn(),
}));
jest.mock("../../../../context/ThemeContext", () => ({
  useTheme: () => ({ theme: { primary: "#004481", textSecondary: "#666" } }),
}));

describe("LicenseClaimBanner (#987)", () => {
  it.each([
    [undefined, "Votre licence n'est pas encore rattachée"],
    ["AWAITING_PROOF", "Votre licence n'est pas encore rattachée"],
    ["PENDING", "Attestation en cours de vérification"],
    ["REJECTED", "Attestation refusée"],
  ])("%s: %s", async (status, title) => {
    (useLicenseClaim as jest.Mock).mockReturnValue({
      claim: status ? { status } : undefined,
    });
    const onPress = jest.fn();
    const { getByText, getByTestId } = await render(
      <LicenseClaimBanner onPress={onPress} />,
    );
    expect(getByText(title)).toBeTruthy();
    await fireEvent.press(getByTestId("license-claim-banner"));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

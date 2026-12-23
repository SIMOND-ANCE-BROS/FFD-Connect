import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import * as ImagePicker from "expo-image-picker";
import React from "react";
import { createMockScreenProps } from "../../../../utils/testUtils";
import { isSensitiveScreenShown } from "../../../../utils/sentryPrivacy";
import { useLicenseClaim } from "../../hooks/useLicenseClaim";
import { LicenseClaimScreen } from "../LicenseClaimScreen";

jest.mock("../../hooks/useLicenseClaim", () => ({
  useLicenseClaim: jest.fn(),
}));
jest.mock("../../../../context/ThemeContext", () => ({
  useTheme: () => ({
    theme: { primary: "#004481", danger: "#c00", text: "#111" },
    isDark: false,
  }),
}));
jest.mock("../../../../utils/compressImage", () => ({
  compressPickedImage: (asset: { uri: string }) =>
    Promise.resolve({ ...asset, uri: `${asset.uri}#small` }),
}));
jest.mock("expo-image-picker", () => ({
  MediaTypeOptions: { Images: "Images" },
  requestMediaLibraryPermissionsAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));

const mutate = jest.fn();
const refetch = jest.fn();
const mockClaim = (claim: object | undefined, isLoading = false) =>
  (useLicenseClaim as jest.Mock).mockReturnValue({
    claim,
    isLoading,
    refetch,
    submit: { mutate, isPending: false },
  });

const awaiting = {
  hasLicense: false,
  status: "AWAITING_PROOF",
  licenseNumber: "FFD-1",
  rejectionReason: null,
};

const renderScreen = () =>
  render(
    <LicenseClaimScreen
      {...createMockScreenProps("LicenseClaim", undefined)}
    />,
  );

describe("LicenseClaimScreen (#987)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (
      ImagePicker.requestMediaLibraryPermissionsAsync as jest.Mock
    ).mockResolvedValue({ granted: true });
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [{ uri: "file:///a.jpg" }],
    });
  });

  it("sends the number given at sign-up with the compressed photo", async () => {
    mockClaim(awaiting);
    const { getByTestId } = await renderScreen();
    expect(getByTestId("license-claim-number-input").props.value).toBe("FFD-1");
    expect(isSensitiveScreenShown()).toBe(true);

    await fireEvent.press(getByTestId("license-claim-pick"));
    await waitFor(() =>
      expect(getByTestId("license-claim-preview")).toBeTruthy(),
    );
    await fireEvent.press(getByTestId("license-claim-submit"));

    expect(mutate).toHaveBeenCalledWith(
      { licenseNumber: "FFD-1", photoUri: "file:///a.jpg#small" },
      expect.anything(),
    );
  });

  it("asks for what is missing before sending", async () => {
    mockClaim({ ...awaiting, licenseNumber: null });
    const { getByTestId, getByText } = await renderScreen();
    await fireEvent.press(getByTestId("license-claim-submit"));
    expect(getByText("Saisissez votre numéro de licence.")).toBeTruthy();

    await fireEvent.changeText(
      getByTestId("license-claim-number-input"),
      " FFD-2 ",
    );
    await fireEvent.press(getByTestId("license-claim-submit"));
    expect(getByText("Ajoutez la photo de votre attestation.")).toBeTruthy();
    expect(mutate).not.toHaveBeenCalled();
  });

  it("says when the photos are not accessible", async () => {
    mockClaim(awaiting);
    (
      ImagePicker.requestMediaLibraryPermissionsAsync as jest.Mock
    ).mockResolvedValue({ granted: false });
    const { getByTestId, findByText } = await renderScreen();
    await fireEvent.press(getByTestId("license-claim-pick"));
    expect(await findByText(/accès à vos photos est refusé/)).toBeTruthy();
  });

  it("shows why the server refused the upload", async () => {
    mockClaim(awaiting);
    const { getByTestId, getByText } = await renderScreen();
    await fireEvent.press(getByTestId("license-claim-pick"));
    await waitFor(() =>
      expect(getByTestId("license-claim-preview")).toBeTruthy(),
    );
    await fireEvent.press(getByTestId("license-claim-submit"));
    const [, handlers] = mutate.mock.calls[0] as [
      unknown,
      { onError: (e: Error) => void },
    ];
    await act(async () =>
      handlers.onError(new Error("Numéro de licence introuvable")),
    );
    expect(getByText("Numéro de licence introuvable")).toBeTruthy();
  });

  it("gives the reason of a refusal, and lets the licensee try again", async () => {
    mockClaim({
      ...awaiting,
      status: "REJECTED",
      rejectionReason: "ILLEGIBLE",
    });
    const { getByText, getByTestId } = await renderScreen();
    expect(getByText("Motif : Document illisible")).toBeTruthy();
    expect(getByTestId("license-claim-submit")).toBeTruthy();
  });

  it("only waits while the attestation is being checked", async () => {
    mockClaim({ ...awaiting, status: "PENDING" });
    const { getByText, queryByTestId } = await renderScreen();
    expect(getByText("Vérification en cours")).toBeTruthy();
    expect(queryByTestId("license-claim-submit")).toBeNull();
  });

  it("confirms once the licence is linked", async () => {
    mockClaim({ ...awaiting, hasLicense: true, status: "APPROVED" });
    const { getByText } = await renderScreen();
    expect(getByText("Licence rattachée")).toBeTruthy();
  });

  it("offers to retry when the state cannot be loaded", async () => {
    mockClaim(undefined);
    const { getByTestId } = await renderScreen();
    await fireEvent.press(getByTestId("license-claim-retry"));
    expect(refetch).toHaveBeenCalled();
  });
});

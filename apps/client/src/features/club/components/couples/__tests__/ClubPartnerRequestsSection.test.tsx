import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";
import { Alert, type AlertButton } from "react-native";
import type { AppTheme } from "../../../../../context/ThemeContext";
import type { ClubPartnerRequestDto } from "../../../../../services/api/partner-request-api";
import { ERROR_MESSAGES } from "../../../../../constants/errorMessages";
import {
  CLUB_PARTNER_REQUESTS_LOAD_ERROR,
  ClubPartnerRequestsSection,
} from "../ClubPartnerRequestsSection";

// AppText / AppButton read the theme from the context.
jest.mock("../../../../../context/ThemeContext", () => ({
  useTheme: () => ({
    theme: {
      surface: "#fff",
      background: "#fafafa",
      text: "#111",
      textSecondary: "#666",
      border: "#ddd",
      primary: "#004481",
    },
    isDark: false,
  }),
}));
jest.mock("../../../../../api/client", () => ({}));
jest.mock("../../../../../api/generated", () => ({}));

const theme = {
  surface: "#fff",
  text: "#111",
  textSecondary: "#666",
  border: "#ddd",
  primary: "#004481",
  mutedFill: "#eee",
  onMuted: "#333",
} as unknown as AppTheme;

const request = (
  overrides: Partial<ClubPartnerRequestDto> = {},
): ClubPartnerRequestDto => ({
  id: "r1",
  createdAt: "2026-12-01T10:00:00.000Z",
  partnerRespondedAt: "2026-12-02T10:00:00.000Z",
  requester: {
    id: "u1",
    firstName: "Léa",
    lastName: "Martin",
    clubName: "Danse Club",
  },
  partner: {
    id: "u2",
    firstName: "Tom",
    lastName: "Durand",
    clubName: "Danse Club",
  },
  interClub: false,
  coupleAgeGroup: "Adulte",
  suggestedLevelLatin: "D",
  suggestedLevelStandard: "E",
  suggestedCategories: ["Latine", "Standard"],
  ...overrides,
});

const pressAlertButton = (spy: jest.SpyInstance, text: string) => {
  const buttons = spy.mock.calls.at(-1)?.[2] as AlertButton[];
  buttons.find((b) => b.text === text)?.onPress?.();
};

describe("ClubPartnerRequestsSection (#875)", () => {
  let alertSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  });

  it("renders nothing without a request", async () => {
    const { queryByTestId } = await render(
      <ClubPartnerRequestsSection
        theme={theme}
        requests={[]}
        busyId={null}
        loadError={false}
        onRetry={jest.fn()}
        onValidate={jest.fn()}
      />,
    );
    expect(queryByTestId("club-partner-requests")).toBeNull();
  });

  it("shows both dancers and the age and level suggestion", async () => {
    const { getByText, queryByText } = await render(
      <ClubPartnerRequestsSection
        theme={theme}
        requests={[request()]}
        busyId={null}
        loadError={false}
        onRetry={jest.fn()}
        onValidate={jest.fn()}
      />,
    );

    expect(getByText("Demandes des danseurs")).toBeTruthy();
    expect(getByText(/Léa Martin.*Tom Durand/)).toBeTruthy();
    const suggestion = getByText(/Classe d'âge/).props.children as string;
    expect(suggestion).toMatch(/Classe d'âge.*Adulte/);
    expect(suggestion).toMatch(/Niveau conseillé.*D.*E/);
    expect(suggestion).toMatch(/Types de danse.*Latines?, Standards?/);
    expect(queryByText("Inter-club")).toBeNull();
  });

  it("flags an inter-club request with the partner's club", async () => {
    const { getByText } = await render(
      <ClubPartnerRequestsSection
        theme={theme}
        requests={[
          request({
            interClub: true,
            partner: {
              id: "u2",
              firstName: "Tom",
              lastName: "Durand",
              clubName: "Autre Club",
            },
          }),
        ]}
        busyId={null}
        loadError={false}
        onRetry={jest.fn()}
        onValidate={jest.fn()}
      />,
    );

    expect(getByText("Inter-club")).toBeTruthy();
    expect(getByText("Partenaire licencié à Autre Club")).toBeTruthy();
  });

  it("validates and confirms the couple creation", async () => {
    const onValidate = jest.fn().mockResolvedValue({
      id: "r1",
      status: "ACCEPTED",
      partnershipId: "p1",
      partnershipStatus: "ACTIVE",
    });
    const { getByText } = await render(
      <ClubPartnerRequestsSection
        theme={theme}
        requests={[request()]}
        busyId={null}
        loadError={false}
        onRetry={jest.fn()}
        onValidate={onValidate}
      />,
    );

    await fireEvent.press(getByText("Valider"));

    expect(onValidate).toHaveBeenCalledWith({ id: "r1", accepted: true });
    await waitFor(() =>
      expect(alertSpy).toHaveBeenCalledWith(
        "Couple créé",
        "Léa Martin et Tom Durand forment désormais un couple.",
      ),
    );
  });

  it("says when the partner's club still has to confirm", async () => {
    const onValidate = jest.fn().mockResolvedValue({
      id: "r1",
      status: "ACCEPTED",
      partnershipId: "p1",
      partnershipStatus: "PENDING_SECOND_CLUB",
    });
    const { getByText } = await render(
      <ClubPartnerRequestsSection
        theme={theme}
        requests={[request({ interClub: true })]}
        busyId={null}
        loadError={false}
        onRetry={jest.fn()}
        onValidate={onValidate}
      />,
    );

    await fireEvent.press(getByText("Valider"));

    await waitFor(() =>
      expect(alertSpy).toHaveBeenCalledWith(
        "Couple créé",
        "En attente de validation par le club partenaire.",
      ),
    );
  });

  it("refuses only after confirmation", async () => {
    const onValidate = jest.fn().mockResolvedValue({
      id: "r1",
      status: "REJECTED_BY_CLUB",
      partnershipId: null,
      partnershipStatus: null,
    });
    const { getByText } = await render(
      <ClubPartnerRequestsSection
        theme={theme}
        requests={[request()]}
        busyId={null}
        loadError={false}
        onRetry={jest.fn()}
        onValidate={onValidate}
      />,
    );

    await fireEvent.press(getByText("Refuser"));
    expect(onValidate).not.toHaveBeenCalled();
    pressAlertButton(alertSpy, "Refuser");

    expect(onValidate).toHaveBeenCalledWith({ id: "r1", accepted: false });
  });

  it("shows the server message when the request was already handled", async () => {
    const onValidate = jest
      .fn()
      .mockRejectedValue(new Error("Cette demande a déjà été traitée."));
    const { getByText } = await render(
      <ClubPartnerRequestsSection
        theme={theme}
        requests={[request()]}
        busyId={null}
        loadError={false}
        onRetry={jest.fn()}
        onValidate={onValidate}
      />,
    );

    await fireEvent.press(getByText("Valider"));

    await waitFor(() =>
      expect(alertSpy).toHaveBeenCalledWith(
        "Erreur",
        "Cette demande a déjà été traitée.",
      ),
    );
  });

  it("falls back to the generic message when the error has none", async () => {
    const onValidate = jest.fn().mockRejectedValue(new Error(""));
    const { getByText } = await render(
      <ClubPartnerRequestsSection
        theme={theme}
        requests={[request()]}
        busyId={null}
        loadError={false}
        onRetry={jest.fn()}
        onValidate={onValidate}
      />,
    );

    await fireEvent.press(getByText("Valider"));

    await waitFor(() =>
      expect(alertSpy).toHaveBeenCalledWith(
        "Erreur",
        ERROR_MESSAGES.OPERATION_FAILED,
      ),
    );
  });

  it("shows an error row with « Réessayer » when loading failed", async () => {
    const onRetry = jest.fn();
    const { getByTestId, getByText } = await render(
      <ClubPartnerRequestsSection
        theme={theme}
        requests={[]}
        busyId={null}
        loadError
        onRetry={onRetry}
        onValidate={jest.fn()}
      />,
    );

    expect(getByText("Demandes des danseurs")).toBeTruthy();
    expect(getByText(CLUB_PARTNER_REQUESTS_LOAD_ERROR)).toBeTruthy();
    await fireEvent.press(getByTestId("club-partner-requests-retry"));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("shows no error row when loading succeeded", async () => {
    const { queryByTestId } = await render(
      <ClubPartnerRequestsSection
        theme={theme}
        requests={[request()]}
        busyId={null}
        loadError={false}
        onRetry={jest.fn()}
        onValidate={jest.fn()}
      />,
    );

    expect(queryByTestId("club-partner-requests-error")).toBeNull();
  });
});

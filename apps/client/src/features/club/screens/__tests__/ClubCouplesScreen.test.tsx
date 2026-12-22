import { render, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React, { PropsWithChildren } from "react";
import { useTheme } from "../../../../context/ThemeContext";
import { ClubService } from "../../services/ClubService";
import { useClubPartnerRequests } from "../../hooks/useClubPartnerRequests";
import { ClubCouplesScreen } from "../ClubCouplesScreen";
import { settleFlashListAfterEach } from "../../../../__tests__/mocks/settleFlashList";

jest.mock("../../../../context/ThemeContext", () => ({
  ThemeProvider: ({ children }: PropsWithChildren) => <>{children}</>,
  useTheme: jest.fn(),
}));

jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ goBack: jest.fn(), navigate: jest.fn() }),
}));

jest.mock("../../../auth/context/AuthContext", () => ({
  useAuthRepository: () => ({
    getAuthConfig: jest.fn().mockResolvedValue({ clubName: "Danse Club" }),
  }),
}));

jest.mock("../../services/ClubService", () => ({
  ClubService: { getPartnerships: jest.fn() },
}));

jest.mock("../../hooks/useClubPartnerRequests", () => ({
  useClubPartnerRequests: jest.fn(),
}));

const partnerRequestsMock = useClubPartnerRequests as jest.Mock;

const request = {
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
  suggestedLevelLatin: null,
  suggestedLevelStandard: null,
  suggestedCategories: [],
};

const renderScreen = () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ClubCouplesScreen />
    </QueryClientProvider>,
  );
};

describe("ClubCouplesScreen — dancers' couple requests (#875)", () => {
  settleFlashListAfterEach();

  beforeEach(() => {
    jest.clearAllMocks();
    (useTheme as jest.Mock).mockReturnValue({
      theme: {
        background: "#fff",
        surface: "#f2f2f2",
        text: "#111",
        textSecondary: "#666",
        primary: "#3b82f6",
        primaryFill: "#3b82f6",
        border: "#e5e7eb",
      },
      isDark: false,
    });
    (ClubService.getPartnerships as jest.Mock).mockResolvedValue({
      partnerships: [],
      myClubId: "c1",
    });
  });

  it("lists the requests waiting for the club above the active couples", async () => {
    partnerRequestsMock.mockReturnValue({
      requests: [request],
      refetch: jest.fn(),
      validateRequest: jest.fn(),
      busyId: null,
    });

    const { getByText } = await renderScreen();

    await waitFor(() =>
      expect(getByText("Demandes des danseurs")).toBeTruthy(),
    );
    expect(getByText("Valider")).toBeTruthy();
    expect(getByText("Aucun couple actif")).toBeTruthy();
  });

  it("shows no section when nothing is waiting", async () => {
    partnerRequestsMock.mockReturnValue({
      requests: [],
      refetch: jest.fn(),
      validateRequest: jest.fn(),
      busyId: null,
    });

    const { getByText, queryByText } = await renderScreen();

    await waitFor(() => expect(getByText("Aucun couple actif")).toBeTruthy());
    expect(queryByText("Demandes des danseurs")).toBeNull();
  });
});

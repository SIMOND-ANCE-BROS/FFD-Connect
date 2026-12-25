// Gives FlashList a measured window: since 2.3 it ignores the end of a list
// whose window measures 0, as in Jest.
import "@shopify/flash-list/jestSetup";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React, { PropsWithChildren } from "react";
import { Alert, type AlertButton } from "react-native";
import { mockTheme } from "../../../../__tests__/mocks/mockTheme";
import { settleFlashListAfterEach } from "../../../../__tests__/mocks/settleFlashList";
import { useTheme } from "../../../../context/ThemeContext";
import { ClubMembershipApi } from "../../../../services/api/club-membership-api";
import { currentSeason } from "../../../../utils/clubMembership";
import { ClubMembershipsScreen } from "../ClubMembershipsScreen";

jest.mock("../../../../context/ThemeContext", () => ({
  ThemeProvider: ({ children }: PropsWithChildren) => <>{children}</>,
  useTheme: jest.fn(),
}));
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ goBack: jest.fn() }),
}));
jest.mock("../../../../services/api/club-membership-api", () => ({
  ClubMembershipApi: {
    getCampaign: jest.fn(),
    saveCampaign: jest.fn(),
    getFollowUp: jest.fn(),
    recordForMember: jest.fn(),
    removeForMember: jest.fn(),
    remindNotRenewed: jest.fn(),
  },
}));

const api = ClubMembershipApi as jest.Mocked<typeof ClubMembershipApi>;
const season = currentSeason();

const adult = {
  id: "p1",
  label: "Adulte",
  description: null,
  priceCents: 25000,
};
const member = (id: string, lastName: string, membership: object | null) => ({
  id,
  firstName: "Test",
  lastName,
  membership: membership && {
    id: `a-${id}`,
    planId: "p1",
    planLabel: "Adulte",
    amountCents: 20000,
    paymentMethod: "CHECK",
    paidAt: null,
    createdAt: "2026-09-01T10:00:00Z",
    ...membership,
  },
});

const page = (over: object = {}) =>
  ({
    counts: { members: 3, paid: 1, pendingPayment: 1, notRenewed: 1 },
    data: [
      member("m1", "Un", { status: "PAID" }),
      member("m2", "Deux", { status: "PENDING_PAYMENT", planId: "old" }),
      member("m3", "Trois", null),
    ],
    meta: { total: 3, skip: 0, take: 30, hasMore: false },
    ...over,
  }) as never;

const show = async () => {
  const client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <ClubMembershipsScreen />
    </QueryClientProvider>,
  );
};

/** Presses a button of the last confirmation dialog. */
const confirm = async (text: string) => {
  const calls = jest.mocked(Alert.alert).mock.calls;
  const buttons = calls[calls.length - 1][2] as AlertButton[];
  await act(async () => {
    buttons.find((b) => b.text === text)?.onPress?.();
    await Promise.resolve();
  });
};

describe("ClubMembershipsScreen (#647)", () => {
  settleFlashListAfterEach();

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Alert, "alert").mockImplementation(() => {});
    jest.mocked(useTheme).mockReturnValue({
      theme: mockTheme,
      isDark: false,
    } as never);
    api.getCampaign.mockResolvedValue({ season, isOpen: true, plans: [adult] });
    api.saveCampaign.mockResolvedValue({ season, isOpen: true, plans: [] });
    api.getFollowUp.mockResolvedValue(page());
    api.recordForMember.mockResolvedValue({} as never);
    api.removeForMember.mockResolvedValue(undefined);
  });

  it("shows the plans and who paid, still has to, or did not renew", async () => {
    const ui = await show();
    await ui.findByText("Test Un");
    ui.getByText("Adhésions ouvertes");
    ui.getByText("Réglé");
    ui.getByText("En attente");
    ui.getByText("Non renouvelé");
    ui.getByText("Non renouvelés (1)");
    await fireEvent.press(ui.getByTestId("membership-filter-PAID"));
    await waitFor(() =>
      expect(api.getFollowUp).toHaveBeenLastCalledWith(season, "PAID", 0),
    );
    await fireEvent.press(ui.getByTestId(`membership-season-${season + 1}`));
    await waitFor(() =>
      expect(api.getCampaign).toHaveBeenLastCalledWith(season + 1),
    );
  });

  it("reminds the members who did not renew, once confirmed", async () => {
    api.remindNotRenewed.mockResolvedValue({ recipientCount: 1 } as never);
    const ui = await show();
    await fireEvent.press(await ui.findByTestId("membership-remind"));
    expect(api.remindNotRenewed).not.toHaveBeenCalled();
    await confirm("Relancer");
    expect(api.remindNotRenewed).toHaveBeenCalledWith(
      season,
      expect.any(String),
    );
    await waitFor(() =>
      expect(Alert.alert).toHaveBeenLastCalledWith(
        "Relance envoyée",
        "1 membre l'a reçue.",
      ),
    );
    api.remindNotRenewed.mockResolvedValue({ recipientCount: 4 } as never);
    await fireEvent.press(ui.getByTestId("membership-remind"));
    await confirm("Relancer");
    await waitFor(() =>
      expect(Alert.alert).toHaveBeenLastCalledWith(
        "Relance envoyée",
        "4 membres l'ont reçue.",
      ),
    );
    api.remindNotRenewed.mockRejectedValue(new Error("Déjà relancés."));
    await fireEvent.press(ui.getByTestId("membership-remind"));
    await confirm("Relancer");
    await waitFor(() =>
      expect(Alert.alert).toHaveBeenLastCalledWith("Erreur", "Déjà relancés."),
    );
  });

  it("offers no reminder while closed or when everyone renewed", async () => {
    api.getFollowUp.mockResolvedValue(
      page({
        counts: { members: 1, paid: 1, pendingPayment: 0, notRenewed: 0 },
      }),
    );
    const ui = await show();
    await ui.findByText("Test Un");
    expect(ui.queryByTestId("membership-remind")).toBeNull();
    api.getFollowUp.mockResolvedValue(page());
    api.getCampaign.mockResolvedValue({
      season: season + 1,
      isOpen: false,
      plans: [adult],
    });
    await fireEvent.press(ui.getByTestId(`membership-season-${season + 1}`));
    await ui.findByText("Adhésions fermées");
    await ui.findByText("Non renouvelés (1)");
    expect(ui.queryByTestId("membership-remind")).toBeNull();
  });

  it("adds a plan after the others, refusing a wrong price", async () => {
    const ui = await show();
    await fireEvent.press(await ui.findByTestId("membership-add-plan"));
    await fireEvent.changeText(
      ui.getByTestId("membership-plan-label"),
      " Jeune ",
    );
    await fireEvent.changeText(ui.getByTestId("membership-plan-price"), "abc");
    await fireEvent.press(ui.getByTestId("membership-plan-modal-submit"));
    await ui.findByText(/Saisissez un prix en euros/);
    expect(api.saveCampaign).not.toHaveBeenCalled();
    await fireEvent.changeText(
      ui.getByTestId("membership-plan-price"),
      "150,50",
    );
    await fireEvent.press(ui.getByTestId("membership-plan-modal-submit"));
    await waitFor(() =>
      expect(ui.queryByTestId("membership-plan-modal")).toBeNull(),
    );
    expect(api.saveCampaign).toHaveBeenCalledWith(season, {
      isOpen: true,
      plans: [
        {
          id: "p1",
          label: "Adulte",
          description: undefined,
          priceCents: 25000,
        },
        { label: "Jeune", description: undefined, priceCents: 15050 },
      ],
    });
  });

  it("edits a plan in place", async () => {
    const ui = await show();
    await fireEvent.press(await ui.findByTestId("membership-plan-p1"));
    await fireEvent.changeText(
      ui.getByTestId("membership-plan-description"),
      "Dès 18 ans",
    );
    await fireEvent.press(ui.getByTestId("membership-plan-modal-submit"));
    await waitFor(() =>
      expect(api.saveCampaign).toHaveBeenCalledWith(season, {
        isOpen: true,
        plans: [
          {
            id: "p1",
            label: "Adulte",
            description: "Dès 18 ans",
            priceCents: 25000,
          },
        ],
      }),
    );
  });

  it("removing the last plan also closes the campaign", async () => {
    const ui = await show();
    await fireEvent.press(await ui.findByTestId("membership-plan-p1"));
    await fireEvent.press(ui.getByTestId("membership-plan-modal-destructive"));
    expect(api.saveCampaign).not.toHaveBeenCalled();
    await confirm("Retirer");
    expect(api.saveCampaign).toHaveBeenCalledWith(season, {
      isOpen: false,
      plans: [],
    });
    await waitFor(() =>
      expect(ui.queryByTestId("membership-plan-modal")).toBeNull(),
    );
  });

  it("closes the campaign, and shows a failure", async () => {
    api.saveCampaign.mockRejectedValue(new Error("Refusé."));
    const ui = await show();
    await fireEvent.press(await ui.findByTestId("membership-toggle-open"));
    await waitFor(() =>
      expect(Alert.alert).toHaveBeenCalledWith("Erreur", "Refusé."),
    );
    expect(api.saveCampaign.mock.calls[0][1].isOpen).toBe(false);
  });

  it("records the payment of a member who had not renewed", async () => {
    const ui = await show();
    await fireEvent.press(await ui.findByTestId("membership-member-m3"));
    await fireEvent.press(ui.getByTestId("record-method-CASH"));
    await fireEvent.press(ui.getByTestId("record-membership-modal-submit"));
    await waitFor(() =>
      expect(ui.queryByTestId("record-membership-modal")).toBeNull(),
    );
    // The only plan is pre-selected, « Règlement reçu » too.
    expect(api.recordForMember).toHaveBeenCalledWith(season, "m3", {
      planId: "p1",
      paymentMethod: "CASH",
      status: "PAID",
    });
  });

  it("keeps the agreed plan and price of a member, even removed since", async () => {
    const ui = await show();
    await fireEvent.press(await ui.findByTestId("membership-member-m2"));
    expect(
      ui.getByTestId("record-plan-old").props.accessibilityState,
    ).toMatchObject({ checked: true });
    ui.getByText(/^200,00\s€$/);
    await fireEvent.press(
      ui.getByTestId("record-membership-modal-destructive"),
    );
    await confirm("Retirer");
    expect(api.removeForMember).toHaveBeenCalledWith(season, "m2");
  });

  it("without plans, asks for one before recording anyone", async () => {
    api.getCampaign.mockResolvedValue({ season, isOpen: false, plans: [] });
    const ui = await show();
    await fireEvent.press(await ui.findByTestId("membership-member-m3"));
    ui.getByText("Ajoutez d'abord un tarif d'adhésion.");
    expect(ui.queryByTestId("membership-toggle-open")).toBeNull();
  });

  it("a failed load says so and can be retried", async () => {
    api.getFollowUp.mockRejectedValueOnce(new Error("x"));
    const ui = await show();
    await fireEvent.press(await ui.findByTestId("membership-retry"));
    await ui.findByText("Test Un");
  });

  it("loads the next page at the end of the list", async () => {
    api.getFollowUp.mockResolvedValueOnce(
      page({ meta: { total: 40, skip: 0, take: 30, hasMore: true } }),
    );
    const ui = await show();
    await ui.findByText("Test Un");
    await waitFor(() =>
      expect(api.getFollowUp).toHaveBeenLastCalledWith(season, undefined, 30),
    );
  });
});

import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";
import type { AppTheme } from "../../../../context/ThemeContext";
import { mockTheme } from "../../../../__tests__/mocks/mockTheme";
import type { MyMembershipCampaignDto } from "../../../../services/api/club-membership-api";
import { ClubMembershipSection } from "../ClubMembershipSection";

jest.mock("../../../../context/ThemeContext", () => {
  const { mockTheme: theme } = jest.requireActual<{ mockTheme: unknown }>(
    "../../../../__tests__/mocks/mockTheme",
  );
  return { useTheme: () => ({ theme, isDark: false }) };
});

const theme = mockTheme as unknown as AppTheme;

const campaign = (
  over: Partial<MyMembershipCampaignDto> = {},
): MyMembershipCampaignDto => ({
  season: 2026,
  isOpen: true,
  plans: [
    { id: "p1", label: "Adulte", description: "Dès 18 ans", priceCents: 25000 },
    { id: "p2", label: "Jeune", description: null, priceCents: 0 },
  ],
  membership: null,
  ...over,
});

const membership = (status: "PAID" | "PENDING_PAYMENT", planId = "p1") => ({
  id: "a",
  planId,
  planLabel: "Adulte",
  amountCents: 25000,
  status,
  paymentMethod: "CHECK" as const,
  paidAt: null,
  createdAt: "2026-09-01T10:00:00Z",
});

const show = async (
  campaigns: MyMembershipCampaignDto[],
  onChoose = jest.fn().mockResolvedValue({}),
) => ({
  onChoose,
  ...(await render(
    <ClubMembershipSection
      theme={theme}
      campaigns={campaigns}
      onChoose={onChoose}
    />,
  )),
});

describe("ClubMembershipSection (#647)", () => {
  it("is hidden when the club offers nothing", async () => {
    expect((await show([])).toJSON()).toBeNull();
  });

  it("sends the plan and the payment method, then closes", async () => {
    const ui = await show([campaign()]);
    await fireEvent.press(ui.getByTestId("club-membership-choose-2026"));
    await fireEvent.press(ui.getByTestId("choose-plan-p2"));
    // Nothing is sent before both choices are made.
    await fireEvent.press(ui.getByTestId("choose-membership-modal-submit"));
    expect(ui.onChoose).not.toHaveBeenCalled();
    await fireEvent.press(ui.getByTestId("choose-method-TRANSFER"));
    await fireEvent.press(ui.getByTestId("choose-membership-modal-submit"));
    await waitFor(() =>
      expect(ui.queryByTestId("choose-membership-modal")).toBeNull(),
    );
    expect(ui.onChoose).toHaveBeenCalledWith({
      season: 2026,
      body: { planId: "p2", paymentMethod: "TRANSFER" },
    });
  });

  it("a refusal is shown and the form stays open", async () => {
    const ui = await show(
      [campaign({ membership: membership("PENDING_PAYMENT") })],
      jest.fn().mockRejectedValue(new Error("Déjà réglée.")),
    );
    ui.getByText(/À régler auprès de votre club \(chèque\)/);
    await fireEvent.press(ui.getByText("Modifier mon choix"));
    // The current choice is pre-selected.
    await fireEvent.press(ui.getByTestId("choose-membership-modal-submit"));
    expect(await ui.findByText("Déjà réglée.")).toBeTruthy();
    expect(ui.getByTestId("choose-membership-modal")).toBeTruthy();
  });

  it("a paid or closed campaign cannot be changed", async () => {
    const ui = await show([
      campaign({ membership: membership("PAID") }),
      campaign({
        season: 2027,
        isOpen: false,
        membership: membership("PENDING_PAYMENT"),
      }),
    ]);
    ui.getByText(/bien reçu votre règlement/);
    ui.getByText(/Les adhésions sont fermées/);
    expect(ui.queryByTestId("club-membership-choose-2026")).toBeNull();
    expect(ui.queryByTestId("club-membership-choose-2027")).toBeNull();
  });
});

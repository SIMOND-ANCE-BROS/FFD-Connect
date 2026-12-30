import { fireEvent, render } from "@testing-library/react-native";
import React from "react";
import type { useWindowDimensions } from "react-native";
import type { AppTheme } from "../../../../../context/ThemeContext";
import type { Event } from "../../../context/CompetitionContext";
import { CompetitionEventCard } from "../CompetitionEventCard";

jest.mock("../../../../../components/AppButton");
jest.mock("../../../../../components/AppText");

const theme = {
  text: "#000",
  textSecondary: "#666",
  surface: "#fff",
  danger: "#f00",
} as unknown as AppTheme;

const event: Event = {
  id: "evt-1",
  competitionId: "comp-1",
  category: "Latine",
  ageGroup: "Adulte",
  eventType: "COUPLE",
};

const renderCard = (showResults: boolean) =>
  render(
    <CompetitionEventCard
      currentTheme={theme}
      event={event}
      isRegistered={false}
      eligibility={{ eligible: true }}
      isOrganizer={false}
      canSelfRegister={true}
      showResults={showResults}
      onNavigateResults={jest.fn()}
      onRegister={jest.fn()}
      onUnregister={jest.fn()}
    />,
  );

describe("CompetitionEventCard", () => {
  it.each([
    [1, "row"],
    [2, "column"],
  ])(
    "at text scale %s, lays the name and the buttons out in a %s (#22)",
    async (fontScale, flexDirection) => {
      const spy = jest
        .spyOn(
          jest.requireActual<{ default: typeof useWindowDimensions }>(
            "react-native/Libraries/Utilities/useWindowDimensions",
          ),
          "default",
        )
        .mockReturnValue({ width: 390, height: 844, scale: 3, fontScale });
      const { getByTestId } = await renderCard(false);
      expect(getByTestId("event-body-evt-1")).toHaveStyle({ flexDirection });
      spy.mockRestore();
    },
  );

  it("shows the Résultats button when results are available (PAST/LIVE)", async () => {
    const { getByText, queryByText } = await renderCard(true);
    expect(getByText("Résultats")).toBeTruthy();
    // Register UI must be hidden when results are shown.
    expect(queryByText("S'inscrire")).toBeNull();
  });

  it("hides the Résultats button and shows register UI otherwise (UPCOMING)", async () => {
    const { queryByText, getByText } = await renderCard(false);
    expect(queryByText("Résultats")).toBeNull();
    expect(getByText("S'inscrire")).toBeTruthy();
  });

  it.each([
    ["register", true, "Inscription en attente de réseau", "Désinscrire"],
    ["unregister", false, "Désinscription en attente de réseau", "S'inscrire"],
  ] as const)(
    "shows the pending %s badge (offline queue #416)",
    async (pendingAction, isRegistered, label, button) => {
      const { getByText } = await render(
        <CompetitionEventCard
          currentTheme={theme}
          event={event}
          isRegistered={isRegistered}
          eligibility={{ eligible: true }}
          isOrganizer={false}
          canSelfRegister={true}
          showResults={false}
          onNavigateResults={jest.fn()}
          onRegister={jest.fn()}
          onUnregister={jest.fn()}
          pendingAction={pendingAction}
        />,
      );
      expect(getByText(label)).toBeTruthy();
      // The opposite action stays available: it cancels the pending one.
      expect(getByText(button)).toBeTruthy();
    },
  );

  it("shows no pending badge by default", async () => {
    const { queryByText } = await renderCard(false);
    expect(queryByText(/en attente de réseau/)).toBeNull();
  });

  describe("guest (#20)", () => {
    const renderGuestCard = (onSignInToRegister?: () => void) =>
      render(
        <CompetitionEventCard
          currentTheme={theme}
          event={event}
          isRegistered={false}
          eligibility={{ eligible: false, reason: "GUEST" }}
          isOrganizer={false}
          canSelfRegister={undefined}
          showResults={false}
          onNavigateResults={jest.fn()}
          onRegister={jest.fn()}
          onUnregister={jest.fn()}
          onSignInToRegister={onSignInToRegister}
        />,
      );

    it("offers « S'inscrire », which sends the guest to sign in", async () => {
      const onSignIn = jest.fn();
      const onRegister = jest.fn();
      const { getByTestId, queryByText } = await renderGuestCard(onSignIn);

      // Not "not eligible": the guest just needs an account.
      expect(queryByText("Non éligible")).toBeNull();
      await fireEvent.press(getByTestId("guest-register-event-evt-1"));
      expect(onSignIn).toHaveBeenCalledTimes(1);
      expect(onRegister).not.toHaveBeenCalled();
    });

    it("falls back to « Connexion requise » without a sign-in handler", async () => {
      const { getByText, queryByText } = await renderGuestCard();
      expect(getByText("Connexion requise")).toBeTruthy();
      expect(queryByText("S'inscrire")).toBeNull();
    });

    it("never offers it to the organizer", async () => {
      const { queryByText } = await render(
        <CompetitionEventCard
          currentTheme={theme}
          event={event}
          isRegistered={false}
          eligibility={{ eligible: false, reason: "GUEST" }}
          isOrganizer={true}
          canSelfRegister={undefined}
          showResults={false}
          onNavigateResults={jest.fn()}
          onRegister={jest.fn()}
          onUnregister={jest.fn()}
          onSignInToRegister={jest.fn()}
        />,
      );
      expect(queryByText("S'inscrire")).toBeNull();
    });
  });
});

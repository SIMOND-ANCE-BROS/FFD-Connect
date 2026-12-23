// Gives FlashList a measured window: since 2.3 it ignores the end of a list
// whose window measures 0, as in Jest.
import "@shopify/flash-list/jestSetup";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React, { PropsWithChildren } from "react";
import { mockTheme } from "../../../../__tests__/mocks/mockTheme";
import { settleFlashListAfterEach } from "../../../../__tests__/mocks/settleFlashList";
import { useTheme } from "../../../../context/ThemeContext";
import { ClubAnnouncementApi } from "../../../../services/api/club-announcement-api";
import { ClubAnnouncementsScreen } from "../ClubAnnouncementsScreen";

jest.mock("../../../../context/ThemeContext", () => ({
  ThemeProvider: ({ children }: PropsWithChildren) => <>{children}</>,
  useTheme: jest.fn(),
}));
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ goBack: jest.fn() }),
}));
jest.mock("../../../../services/api/club-announcement-api", () => ({
  ClubAnnouncementApi: { list: jest.fn(), send: jest.fn() },
}));

const api = ClubAnnouncementApi as jest.Mocked<typeof ClubAnnouncementApi>;

const sent = {
  id: "a1",
  title: "Inscriptions",
  body: "Avant vendredi",
  recipientCount: 12,
  sentByName: "Ada Min",
  createdAt: "2026-12-23T10:00:00Z",
};
const page = (over: object = {}) => ({
  data: [sent],
  meta: { total: 1, skip: 0, take: 20, hasMore: false },
  memberCount: 12,
  remainingToday: 2,
  ...over,
});

const show = () => {
  const client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <ClubAnnouncementsScreen />
    </QueryClientProvider>,
  );
};

describe("ClubAnnouncementsScreen (#646)", () => {
  settleFlashListAfterEach();

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(useTheme).mockReturnValue({
      theme: mockTheme,
      isDark: false,
    } as never);
    api.list.mockResolvedValue(page());
    api.send.mockResolvedValue(sent);
  });

  it("shows what was sent, to how many members and by whom", async () => {
    const ui = await show();
    await ui.findByText("Avant vendredi");
    ui.getByText(/12 membres · Ada Min/);
    ui.getByText(/Encore 2 annonces possibles sur 24 heures/);
  });

  it("sends a trimmed message once written, then reloads", async () => {
    const ui = await show();
    await fireEvent.press(await ui.findByTestId("announcement-write"));
    ui.getByText("Envoyer à 12 membres");
    await fireEvent.changeText(
      ui.getByTestId("announcement-title"),
      " Open de Lyon ",
    );
    await fireEvent.press(ui.getByTestId("send-announcement-modal-submit"));
    expect(api.send).not.toHaveBeenCalled();
    await fireEvent.changeText(ui.getByTestId("announcement-body"), "Bravo");
    await fireEvent.press(ui.getByTestId("send-announcement-modal-submit"));
    await waitFor(() =>
      expect(ui.queryByTestId("send-announcement-modal")).toBeNull(),
    );
    expect(api.send.mock.calls[0][0]).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown,
      title: "Open de Lyon",
      body: "Bravo",
    });
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
  });

  it("a refusal is shown and a retry keeps the same id", async () => {
    api.send.mockRejectedValueOnce(new Error("Pas de réseau."));
    const ui = await show();
    await fireEvent.press(await ui.findByTestId("announcement-write"));
    await fireEvent.changeText(ui.getByTestId("announcement-title"), "T");
    await fireEvent.changeText(ui.getByTestId("announcement-body"), "B");
    await fireEvent.press(ui.getByTestId("send-announcement-modal-submit"));
    await ui.findByText("Pas de réseau.");
    await fireEvent.press(ui.getByTestId("send-announcement-modal-submit"));
    await waitFor(() => expect(api.send).toHaveBeenCalledTimes(2));
    expect(api.send.mock.calls[1][0].id).toBe(api.send.mock.calls[0][0].id);
  });

  it.each([
    [{ remainingToday: 0 }, /limite d'annonces sur 24 heures/],
    [{ memberCount: 0 }, /Aucun membre de votre club/],
  ])("cannot write when %p", async (state, reason) => {
    api.list.mockResolvedValue(page({ ...state, data: [] }));
    const ui = await show();
    await ui.findByText(reason);
    ui.getByText("Votre club n'a pas encore envoyé d'annonce.");
    await fireEvent.press(ui.getByTestId("announcement-write"));
    expect(ui.queryByTestId("send-announcement-modal")).toBeNull();
  });

  it("a failed load can be retried", async () => {
    api.list.mockRejectedValueOnce(new Error("x"));
    const ui = await show();
    await fireEvent.press(await ui.findByTestId("announcement-retry"));
    await ui.findByText("Avant vendredi");
  });

  it("loads the next page at the end of the list", async () => {
    api.list.mockResolvedValueOnce(
      page({ meta: { total: 30, skip: 0, take: 20, hasMore: true } }),
    );
    const ui = await show();
    await ui.findByText("Avant vendredi");
    await waitFor(() => expect(api.list).toHaveBeenLastCalledWith(20));
  });
});

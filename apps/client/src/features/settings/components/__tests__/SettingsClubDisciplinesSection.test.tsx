import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";
import { Alert } from "react-native";
import {
  ClubDisciplinesApi,
  ClubDisciplinesApiError,
} from "../../../../services/api/club-disciplines-api";
import { SettingsClubDisciplinesSection } from "../SettingsClubDisciplinesSection";

jest.mock("../../../../api/client", () => ({}));

const theme = {
  textSecondary: "#666",
  surface: "#fff",
  text: "#000",
  border: "#ddd",
  primary: "#00f",
} as never;

const item = (code: string, label: string) => ({
  code,
  label,
  domainCode: "LATINES_STANDARDS",
});
const LATIN = item("LATIN", "Danses latines");
const STANDARD = item("STANDARD", "Danses standards");
const mine = (...disciplines: (typeof LATIN)[]) => ({
  disciplines,
  capabilities: [],
  declared: true,
});

describe("SettingsClubDisciplinesSection (#1025)", () => {
  let client: QueryClient;
  let alert: jest.SpyInstance;
  let getMine: jest.SpyInstance;
  let setMine: jest.SpyInstance;

  beforeEach(() => {
    client = new QueryClient({
      defaultOptions: { queries: { gcTime: Infinity } },
    });
    alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    getMine = jest
      .spyOn(ClubDisciplinesApi, "getMine")
      .mockResolvedValue(mine(LATIN));
    setMine = jest.spyOn(ClubDisciplinesApi, "setMine");
    jest.spyOn(ClubDisciplinesApi, "getCatalog").mockResolvedValue([
      {
        code: "LATINES_STANDARDS",
        label: "Latines & standards",
        capabilities: [],
        disciplines: [
          { ...LATIN, aliases: [] },
          { ...STANDARD, aliases: [] },
        ],
      },
    ]);
  });

  afterEach(() => {
    client.clear();
    jest.restoreAllMocks();
  });

  const renderSection = async () =>
    render(
      <QueryClientProvider client={client}>
        <SettingsClubDisciplinesSection theme={theme} />
      </QueryClientProvider>,
    );

  it("checks the club's disciplines and saves a new one", async () => {
    setMine.mockResolvedValue(mine(LATIN, STANDARD));
    const screen = await renderSection();
    const latin = await screen.findByTestId("settings-club-discipline-LATIN");
    const standard = screen.getByTestId("settings-club-discipline-STANDARD");
    expect(latin.props.accessibilityState.checked).toBe(true);
    expect(standard.props.accessibilityState.checked).toBe(false);

    await fireEvent.press(standard);
    await waitFor(() =>
      expect(
        screen.getByTestId("settings-club-discipline-STANDARD").props
          .accessibilityState.checked,
      ).toBe(true),
    );
    expect(setMine).toHaveBeenCalledWith(["LATIN", "STANDARD"]);
  });

  it("keeps at least one discipline", async () => {
    const screen = await renderSection();
    await fireEvent.press(
      await screen.findByTestId("settings-club-discipline-LATIN"),
    );
    expect(setMine).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledWith(
      "Disciplines du club",
      expect.stringContaining("au moins une"),
    );
  });

  it("explains a refused save and keeps the list", async () => {
    setMine.mockRejectedValue(new ClubDisciplinesApiError("Refusé"));
    const screen = await renderSection();
    await fireEvent.press(
      await screen.findByTestId("settings-club-discipline-STANDARD"),
    );
    await waitFor(() => expect(alert).toHaveBeenCalledWith("Erreur", "Refusé"));
    expect(
      screen.getByTestId("settings-club-discipline-STANDARD").props
        .accessibilityState.checked,
    ).toBe(false);
  });

  it("shows a generic message for an unexpected failure", async () => {
    setMine.mockRejectedValue(new Error("boom"));
    const screen = await renderSection();
    await fireEvent.press(
      await screen.findByTestId("settings-club-discipline-STANDARD"),
    );
    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith(
        "Erreur",
        "Impossible d'enregistrer les disciplines du club.",
      ),
    );
  });

  it("removes a discipline when another one stays", async () => {
    getMine.mockResolvedValue(mine(LATIN, STANDARD));
    setMine.mockResolvedValue(mine(STANDARD));
    const screen = await renderSection();
    await fireEvent.press(
      await screen.findByTestId("settings-club-discipline-LATIN"),
    );
    await waitFor(() => expect(setMine).toHaveBeenCalledWith(["STANDARD"]));
  });

  it("stays hidden when the server does not know the disciplines", async () => {
    getMine.mockResolvedValue(null);
    const screen = await renderSection();
    await waitFor(() => expect(getMine).toHaveBeenCalled());
    expect(screen.queryByText("Disciplines du club")).toBeNull();
  });
});

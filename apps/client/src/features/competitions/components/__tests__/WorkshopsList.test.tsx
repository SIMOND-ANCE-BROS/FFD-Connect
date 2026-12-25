import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { settleFlashListAfterEach } from "../../../../__tests__/mocks/settleFlashList";
import { WorkshopsApi } from "../../../../services/api/workshops-api";
import { openExternalUrl } from "../../../../utils/externalUrl";
import { formatParisRange } from "../../utils/competitionCard";
import { WorkshopsList } from "../WorkshopsList";

jest.mock("../../../../services/api/workshops-api", () => ({
  WorkshopsApi: { getUpcoming: jest.fn() },
}));
jest.mock("../../../../utils/externalUrl", () => ({
  ...jest.requireActual("../../../../utils/externalUrl"),
  openExternalUrl: jest.fn().mockResolvedValue(true),
}));
jest.mock("../../../../context/ThemeContext", () => ({
  useTheme: require("../../../../__tests__/mocks/mockTheme").mockUseTheme,
}));
jest.mock("../../../../components/AppText");

const getUpcoming = jest.mocked(WorkshopsApi.getUpcoming);

const latin = {
  id: "w1",
  title: "Stage de danses latines",
  startsAt: "2027-03-05T09:00:00.000Z",
  endsAt: "2027-03-07T16:00:00.000Z",
  city: "Lyon",
  organizer: "Club Exemple",
  url: "https://stage.example.org",
};
const standard = {
  id: "w2",
  title: "Stage de danses standards",
  startsAt: "2027-04-10T08:00:00.000Z",
  endsAt: null,
  city: null,
  organizer: null,
  url: null,
};

describe("WorkshopsList", () => {
  settleFlashListAfterEach();

  let client: QueryClient;
  const show = (search = "") =>
    render(
      <QueryClientProvider client={client}>
        <WorkshopsList search={search} topInset={0} />
      </QueryClientProvider>,
    );

  beforeEach(() => {
    jest.clearAllMocks();
    client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity } },
    });
  });
  afterEach(() => client.clear());

  it("shows the workshops and opens the organiser's page", async () => {
    getUpcoming.mockResolvedValue([latin, standard]);
    const screen = await show();
    expect(await screen.findByText("Stage de danses latines")).toBeTruthy();
    expect(screen.getByText("Du 5 au 7 mars 2027")).toBeTruthy();
    expect(screen.getByText("Lyon")).toBeTruthy();
    expect(screen.getByText("Club Exemple")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("workshop-w1"));
    expect(openExternalUrl).toHaveBeenCalledWith("https://stage.example.org");
  });

  it("offers no link when the calendar gives none", async () => {
    getUpcoming.mockResolvedValue([standard]);
    const screen = await show();
    expect(await screen.findByText("10 avril 2027")).toBeTruthy();
    expect(screen.queryByText("Page de l'organisateur")).toBeNull();
    await fireEvent.press(screen.getByTestId("workshop-w2"));
    expect(openExternalUrl).not.toHaveBeenCalled();
  });

  it("searches the title, city and organiser", async () => {
    getUpcoming.mockResolvedValue([latin, standard]);
    const screen = await show("LYON");
    expect(await screen.findByTestId("workshop-w1")).toBeTruthy();
    expect(screen.queryByTestId("workshop-w2")).toBeNull();
  });

  it("tells an empty calendar from a search without result", async () => {
    getUpcoming.mockResolvedValue([]);
    const screen = await show();
    expect(
      await screen.findByText(
        "Aucun stage à venir dans le calendrier de la fédération.",
      ),
    ).toBeTruthy();
    await screen.rerender(
      <QueryClientProvider client={client}>
        <WorkshopsList search="oslo" topInset={0} />
      </QueryClientProvider>,
    );
    expect(
      screen.getByText("Aucun stage ne correspond à cette recherche."),
    ).toBeTruthy();
  });

  it("says when loading failed, then retries on demand", async () => {
    getUpcoming.mockRejectedValueOnce(new Error("down"));
    const screen = await show();
    const retry = await screen.findByText("Réessayer");
    getUpcoming.mockResolvedValue([latin]);
    await fireEvent.press(retry);
    expect(await screen.findByText("Stage de danses latines")).toBeTruthy();
  });
});

describe("formatParisRange", () => {
  it.each([
    ["2027-03-05T09:00:00Z", null, "5 mars 2027"],
    ["2027-03-05T09:00:00Z", "2027-03-05T17:00:00Z", "5 mars 2027"],
    // 23:30 UTC is already the next day in Paris.
    ["2027-03-04T23:30:00Z", null, "5 mars 2027"],
    [
      "2027-03-30T09:00:00Z",
      "2027-04-02T09:00:00Z",
      "Du 30 mars au 2 avril 2027",
    ],
    [
      "2027-12-30T09:00:00Z",
      "2028-01-02T09:00:00Z",
      "Du 30 décembre 2027 au 2 janvier 2028",
    ],
  ])("formats %s to %s", (start, end, expected) => {
    expect(formatParisRange(start, end)).toBe(expected);
  });
});

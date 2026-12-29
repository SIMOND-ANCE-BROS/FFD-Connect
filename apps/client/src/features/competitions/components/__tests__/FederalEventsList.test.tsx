import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { settleFlashListAfterEach } from "../../../../__tests__/mocks/settleFlashList";
import { FederalEventsApi } from "../../../../services/api/federal-events-api";
import { openExternalUrl } from "../../../../utils/externalUrl";
import { pollSyncCompletion } from "../../hooks/useCompetitionsLogic";
import { formatParisRange } from "../../utils/competitionCard";
import { addFederalEventToCalendar } from "../../utils/addToCalendar";
import { shareEvent } from "../../utils/shareEvent";
import { FederalEventsList } from "../FederalEventsList";
import { FederalEventTypeFilter } from "../FederalEventTypeFilter";

jest.mock("../../../../services/api/federal-events-api", () => ({
  FederalEventsApi: { getUpcoming: jest.fn() },
}));
const mockSyncCompetitions = jest.fn();
jest.mock("../../context/CompetitionContext", () => ({
  useCompetitionRepository: () => ({ syncCompetitions: mockSyncCompetitions }),
}));
jest.mock("../../hooks/useCompetitionsLogic", () => ({
  pollSyncCompletion: jest.fn(),
}));
jest.mock("../../../../utils/externalUrl", () => ({
  ...jest.requireActual("../../../../utils/externalUrl"),
  openExternalUrl: jest.fn().mockResolvedValue(true),
}));
jest.mock("../../../../context/ThemeContext", () => ({
  useTheme: require("../../../../__tests__/mocks/mockTheme").mockUseTheme,
}));
jest.mock("../../../../components/AppText");

jest.mock("../../utils/addToCalendar", () => ({
  addFederalEventToCalendar: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("../../utils/shareEvent", () => ({
  shareEvent: jest.fn().mockResolvedValue(undefined),
}));

const getUpcoming = jest.mocked(FederalEventsApi.getUpcoming);

const latin = {
  id: "w1",
  title: "Stage de danses latines",
  type: "Stage",
  startsAt: "2027-03-05T09:00:00.000Z",
  endsAt: "2027-03-07T16:00:00.000Z",
  city: "Lyon",
  organizer: "Club Exemple",
  url: "https://stage.example.org",
};
const standard = {
  id: "w2",
  title: "Stage de danses standards",
  type: null,
  startsAt: "2027-04-10T08:00:00.000Z",
  endsAt: null,
  city: null,
  organizer: null,
  url: null,
};

describe("FederalEventsList", () => {
  settleFlashListAfterEach();

  let client: QueryClient;
  const show = (search = "", type: string | null = null) =>
    render(
      <QueryClientProvider client={client}>
        <FederalEventsList search={search} type={type} topInset={0} />
      </QueryClientProvider>,
    );

  beforeEach(() => {
    jest.clearAllMocks();
    client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity } },
    });
  });
  afterEach(() => client.clear());

  it("shows the events and opens the organiser's page", async () => {
    getUpcoming.mockResolvedValue([latin, standard]);
    const screen = await show();
    expect(await screen.findByText("Stage de danses latines")).toBeTruthy();
    expect(screen.getByText("Du 5 au 7 mars 2027")).toBeTruthy();
    expect(screen.getByText("Lyon")).toBeTruthy();
    expect(screen.getByText("Club Exemple")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("federal-event-w1"));
    expect(openExternalUrl).toHaveBeenCalledWith("https://stage.example.org");
  });

  it("adds an event to the calendar and shares it (#1460)", async () => {
    getUpcoming.mockResolvedValue([latin]);
    const screen = await show();
    await fireEvent.press(
      await screen.findByLabelText(
        "Ajouter Stage de danses latines à mon agenda",
      ),
    );
    expect(addFederalEventToCalendar).toHaveBeenCalledWith(latin);
    await fireEvent.press(
      screen.getByLabelText("Partager Stage de danses latines"),
    );
    expect(shareEvent).toHaveBeenCalledWith({
      title: latin.title,
      startsAt: latin.startsAt,
      endsAt: latin.endsAt,
      place: "Lyon",
      url: "https://stage.example.org",
    });
    expect(openExternalUrl).not.toHaveBeenCalled();
  });

  it("offers no link when the calendar gives none", async () => {
    getUpcoming.mockResolvedValue([standard]);
    const screen = await show();
    expect(await screen.findByText("10 avril 2027")).toBeTruthy();
    expect(screen.queryByText("Page de l'organisateur")).toBeNull();
    await fireEvent.press(screen.getByTestId("federal-event-w2"));
    expect(openExternalUrl).not.toHaveBeenCalled();
  });

  it("searches the title, city and organiser", async () => {
    getUpcoming.mockResolvedValue([latin, standard]);
    const screen = await show("LYON");
    expect(await screen.findByTestId("federal-event-w1")).toBeTruthy();
    expect(screen.queryByTestId("federal-event-w2")).toBeNull();
  });

  it("tells an empty calendar from a search without result", async () => {
    getUpcoming.mockResolvedValue([]);
    const screen = await show();
    expect(
      await screen.findByText(
        "Aucun événement à venir dans le calendrier de la fédération.",
      ),
    ).toBeTruthy();
    await screen.rerender(
      <QueryClientProvider client={client}>
        <FederalEventsList search="oslo" type={null} topInset={0} />
      </QueryClientProvider>,
    );
    expect(
      screen.getByText("Aucun événement ne correspond à cette recherche."),
    ).toBeTruthy();
  });

  describe("filtering by type (#1443)", () => {
    const course = { ...latin, id: "w3", type: "Formation", title: "Juges" };
    const Tab = () => {
      const [type, setType] = React.useState<string | null>(null);
      return (
        <QueryClientProvider client={client}>
          <FederalEventTypeFilter value={type} onChange={setType} />
          <FederalEventsList search="" type={type} topInset={0} />
        </QueryClientProvider>
      );
    };

    it("offers the calendar's own types and keeps the chosen one", async () => {
      getUpcoming.mockResolvedValue([standard, latin, course]);
      const screen = await render(<Tab />);
      await screen.findByTestId("federal-event-w1");
      expect(
        screen
          .getAllByRole("button")
          .map((button) => button.props.accessibilityLabel as string)
          // The events' own buttons.
          .filter((label) => !/^(Ajouter|Partager) /.test(label)),
      ).toEqual(["Tous", "Formation", "Stage", "Autre"]);

      await fireEvent.press(
        screen.getByTestId("federal-events-type-Formation"),
      );
      expect(screen.getByTestId("federal-event-w3")).toBeTruthy();
      expect(screen.queryByTestId("federal-event-w1")).toBeNull();
      expect(screen.queryByTestId("federal-event-w2")).toBeNull();

      await fireEvent.press(screen.getByTestId("federal-events-type-Autre"));
      expect(screen.getByTestId("federal-event-w2")).toBeTruthy();
      expect(screen.queryByTestId("federal-event-w3")).toBeNull();

      await fireEvent.press(screen.getByTestId("federal-events-type-all"));
      expect(screen.getByTestId("federal-event-w1")).toBeTruthy();
      expect(screen.getByTestId("federal-event-w3")).toBeTruthy();
    });

    it("offers no filter for a single type", async () => {
      getUpcoming.mockResolvedValue([latin]);
      const screen = await render(<Tab />);
      await screen.findByTestId("federal-event-w1");
      expect(screen.queryByTestId("federal-events-types")).toBeNull();
    });

    it("shows everything once the chosen type is gone", async () => {
      getUpcoming.mockResolvedValue([latin]);
      const screen = await show("", "Formation");
      expect(await screen.findByTestId("federal-event-w1")).toBeTruthy();
    });
  });

  describe("pulling the list", () => {
    const pull = async () => {
      getUpcoming.mockResolvedValueOnce([]).mockResolvedValue([latin]);
      const screen = await show();
      await screen.findByText(/Aucun événement à venir/);
      const list = screen.getByTestId("federal-events");
      await act(async () => {
        await list.props.refreshControl.props.onRefresh();
      });
      expect(await screen.findByText("Stage de danses latines")).toBeTruthy();
    };

    it("reads the federal calendar again before the events", async () => {
      mockSyncCompetitions.mockResolvedValue({ jobId: "7" });
      jest.mocked(pollSyncCompletion).mockImplementation(async () => {
        expect(getUpcoming).toHaveBeenCalledTimes(1);
      });
      await pull();
      expect(pollSyncCompletion).toHaveBeenCalledWith("7");
    });

    it("still reads the events when the sync cannot start", async () => {
      mockSyncCompetitions.mockResolvedValue(null);
      await pull();
      expect(pollSyncCompletion).not.toHaveBeenCalled();
    });

    it("still reads the events when the sync cannot be followed", async () => {
      mockSyncCompetitions.mockResolvedValue({ jobId: "7" });
      jest.mocked(pollSyncCompletion).mockRejectedValue(new Error("down"));
      await pull();
    });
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

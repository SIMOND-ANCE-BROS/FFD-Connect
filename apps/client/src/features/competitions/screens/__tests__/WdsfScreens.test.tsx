import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { settleFlashListAfterEach } from "../../../../__tests__/mocks/settleFlashList";
import { WdsfEventsApi } from "../../../../services/api/wdsf-events-api";
import { openExternalUrl } from "../../../../utils/externalUrl";
import { createMockScreenProps } from "../../../../utils/testUtils";
import { WdsfEventsList } from "../../components/WdsfEventsList";
import { WDSF_LOADING_POLL_MS } from "../../hooks/useWdsf";
import { WdsfEventScreen } from "../WdsfEventScreen";
import { WdsfResultsScreen } from "../WdsfResultsScreen";

let mockIsOnline = true;
jest.mock("../../../../hooks/useIsOnline", () => ({
  useIsOnline: () => mockIsOnline,
}));

jest.mock("../../../../services/api/wdsf-events-api", () => ({
  WdsfEventsApi: {
    getEvents: jest.fn(),
    getEvent: jest.fn(),
    getResults: jest.fn(),
  },
}));
jest.mock("../../../../utils/externalUrl", () => ({
  openExternalUrl: jest.fn().mockResolvedValue(true),
}));
jest.mock("../../../../context/ThemeContext", () => ({
  useTheme: require("../../../../__tests__/mocks/mockTheme").mockUseTheme,
}));
jest.mock("../../../../components/AppText");
jest.mock("react-native-safe-area-context", () => {
  const MockReact = require("react");
  return {
    SafeAreaView: ({ children }: { children: React.ReactNode }) =>
      MockReact.createElement("SafeAreaView", {}, children),
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});

const api = jest.mocked(WdsfEventsApi);

const paris = {
  id: "8805",
  city: "Paris",
  country: "France",
  startDate: "2026-12-04",
  endDate: "2026-12-06",
  competitionCount: 2,
  resultCount: 1,
};
const oslo = {
  ...paris,
  id: "8729",
  city: "Oslo",
  country: "Norway",
  resultCount: 0,
};
const done = {
  id: 1,
  name: "World Open Latin Adult in Paris - France on 05/12/2026",
  date: "2026-12-05",
  discipline: "Latin",
  ageGroup: "Adult",
  type: "World Open",
  status: "RESULTS" as const,
};
const cancelled = {
  ...done,
  id: 2,
  name: "Open Standard Youth",
  date: "2026-12-06",
  status: "CANCELLED" as const,
};

describe("WDSF screens", () => {
  settleFlashListAfterEach();

  let client: QueryClient;
  const renderWithClient = (element: React.ReactElement) =>
    render(
      <QueryClientProvider client={client}>{element}</QueryClientProvider>,
    );

  beforeEach(() => {
    jest.clearAllMocks();
    client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity } },
    });
  });
  afterEach(() => client.clear());

  const list = (search = "", onOpen = jest.fn()) => (
    <WdsfEventsList
      period="upcoming"
      search={search}
      topInset={0}
      onOpen={onOpen}
    />
  );

  it("lists the events and opens one", async () => {
    api.getEvents.mockResolvedValue({ state: "READY", events: [paris, oslo] });
    const onOpen = jest.fn();
    const screen = await renderWithClient(list("", onOpen));
    expect(await screen.findByText("Oslo, Norvège")).toBeTruthy();
    expect(screen.getByText("2 épreuves, 1 classement")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("wdsf-event-8805"));
    expect(onOpen).toHaveBeenCalledWith("8805");
  });

  it("filters by French country name", async () => {
    api.getEvents.mockResolvedValue({ state: "READY", events: [paris, oslo] });
    const screen = await renderWithClient(list("norvege"));
    expect(await screen.findByText("Oslo, Norvège")).toBeTruthy();
    expect(screen.queryByText("Paris, France")).toBeNull();
  });

  it("says WDSF is unavailable, then retries on demand", async () => {
    api.getEvents.mockResolvedValueOnce({ state: "UNAVAILABLE", events: [] });
    const screen = await renderWithClient(list());
    expect(await screen.findByText("WDSF indisponible")).toBeTruthy();
    api.getEvents.mockResolvedValue({ state: "READY", events: [paris] });
    await fireEvent.press(screen.getByText("Réessayer"));
    expect(await screen.findByText("Paris, France")).toBeTruthy();
  });

  it("blames the connection, not WDSF, while offline (#1417)", async () => {
    mockIsOnline = false;
    api.getEvents.mockResolvedValueOnce({ state: "UNAVAILABLE", events: [] });
    const screen = await renderWithClient(list());
    expect(await screen.findByText("Pas de connexion")).toBeTruthy();
    expect(screen.queryByText("WDSF indisponible")).toBeNull();
    mockIsOnline = true;
  });

  it("asks again while the server is still reading WDSF", async () => {
    api.getEvents
      .mockResolvedValueOnce({ state: "LOADING", events: [] })
      .mockResolvedValue({ state: "READY", events: [paris] });
    const screen = await renderWithClient(list());
    expect(await screen.findByTestId("wdsf-loading")).toBeTruthy();
    await act(
      () =>
        new Promise((resolve) =>
          setTimeout(resolve, WDSF_LOADING_POLL_MS + 50),
        ),
    );
    expect(await screen.findByText("Paris, France")).toBeTruthy();
  }, 10_000);

  it("stops waiting when a request fails after LOADING", async () => {
    api.getEvents
      .mockResolvedValueOnce({ state: "LOADING", events: [] })
      .mockRejectedValue(new Error("down"));
    const screen = await renderWithClient(list());
    expect(await screen.findByTestId("wdsf-loading")).toBeTruthy();
    await act(() => client.refetchQueries());
    expect(await screen.findByText("WDSF indisponible")).toBeTruthy();
  });

  it("does not show an empty list when offline", async () => {
    onlineManager.setOnline(false);
    try {
      const screen = await renderWithClient(list());
      expect(await screen.findByTestId("wdsf-unavailable")).toBeTruthy();
      expect(api.getEvents).not.toHaveBeenCalled();
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it("keeps the list shown when WDSF becomes unavailable", async () => {
    api.getEvents
      .mockResolvedValueOnce({ state: "READY", events: [paris] })
      .mockResolvedValue({ state: "UNAVAILABLE", events: [] });
    const screen = await renderWithClient(list());
    expect(await screen.findByText("Paris, France")).toBeTruthy();
    await act(() => client.refetchQueries());
    expect(api.getEvents).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Paris, France")).toBeTruthy();
  });

  it("shows an event day by day; only a ranked competition opens", async () => {
    api.getEvent.mockResolvedValue({
      state: "READY",
      event: {
        ...paris,
        officialUrl: "https://www.worlddancesport.org/Events/8805",
        competitions: [done, cancelled],
      },
    });
    const props = createMockScreenProps("WdsfEvent", { eventId: "8805" });
    const screen = await renderWithClient(
      <WdsfEventScreen
        {...(props as unknown as React.ComponentProps<typeof WdsfEventScreen>)}
      />,
    );
    expect(await screen.findByText("samedi 5 décembre 2026")).toBeTruthy();
    expect(screen.getByText("World Open Latin Adult")).toBeTruthy();
    expect(screen.getByText("Annulée")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("wdsf-competition-2"));
    expect(props.navigation.navigate).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId("wdsf-competition-1"));
    expect(props.navigation.navigate).toHaveBeenCalledWith("WdsfResults", {
      competitionId: 1,
    });
    await fireEvent.press(screen.getByTestId("wdsf-official-link"));
    expect(openExternalUrl).toHaveBeenCalledWith(
      "https://www.worlddancesport.org/Events/8805",
    );
  });

  it("shows a provisional ranking and searches it", async () => {
    api.getResults.mockResolvedValue({
      state: "READY",
      competition: { ...done, status: "PROVISIONAL_RESULTS" },
      ranking: [
        { id: 10, rank: 1, name: "A. Un - B. Deux", country: "Germany" },
        { id: 11, rank: 2, name: "C. Trois - D. Quatre", country: "France" },
      ],
    });
    const props = createMockScreenProps("WdsfResults", { competitionId: 1 });
    const screen = await renderWithClient(
      <WdsfResultsScreen
        {...(props as unknown as React.ComponentProps<
          typeof WdsfResultsScreen
        >)}
      />,
    );
    expect(
      await screen.findByLabelText(/1re place.*A\. Un - B\. Deux.*Allemagne/),
    ).toBeTruthy();
    expect(screen.getByText(/Classement provisoire/)).toBeTruthy();
    await fireEvent.changeText(
      screen.getByTestId("wdsf-results-search"),
      "trois",
    );
    expect(screen.queryByText("A. Un - B. Deux")).toBeNull();
    expect(screen.getByText("C. Trois - D. Quatre")).toBeTruthy();
  });

  it("retries an event that failed to load, and goes back", async () => {
    api.getEvent.mockResolvedValueOnce({ state: "UNAVAILABLE" });
    const props = createMockScreenProps("WdsfEvent", { eventId: "8805" });
    const screen = await renderWithClient(
      <WdsfEventScreen
        {...(props as unknown as React.ComponentProps<typeof WdsfEventScreen>)}
      />,
    );
    api.getEvent.mockResolvedValue({
      state: "READY",
      event: { ...paris, officialUrl: "", competitions: [] },
    });
    await fireEvent.press(await screen.findByText("Réessayer"));
    expect(
      await screen.findByText("Aucune épreuve publiée pour cet événement."),
    ).toBeTruthy();
    expect(screen.queryByTestId("wdsf-official-link")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Retour"));
    expect(props.navigation.goBack).toHaveBeenCalledTimes(1);
  });

  it("retries a ranking that failed to load, and goes back", async () => {
    api.getResults.mockResolvedValueOnce({ state: "UNAVAILABLE", ranking: [] });
    const props = createMockScreenProps("WdsfResults", { competitionId: 1 });
    const screen = await renderWithClient(
      <WdsfResultsScreen
        {...(props as unknown as React.ComponentProps<
          typeof WdsfResultsScreen
        >)}
      />,
    );
    api.getResults.mockResolvedValue({
      state: "READY",
      competition: done,
      ranking: [],
    });
    await fireEvent.press(await screen.findByText("Réessayer"));
    expect(
      await screen.findByText("Le classement n'est pas encore publié."),
    ).toBeTruthy();
    await fireEvent.changeText(
      screen.getByTestId("wdsf-results-search"),
      "personne",
    );
    expect(
      screen.getByText("Personne ne correspond à cette recherche."),
    ).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Retour"));
    expect(props.navigation.goBack).toHaveBeenCalledTimes(1);
  });

  it("tells an empty period from a search without match", async () => {
    api.getEvents.mockResolvedValue({ state: "READY", events: [] });
    const screen = await renderWithClient(list());
    expect(
      await screen.findByText(
        "Aucun événement international sur cette période.",
      ),
    ).toBeTruthy();
  });
});

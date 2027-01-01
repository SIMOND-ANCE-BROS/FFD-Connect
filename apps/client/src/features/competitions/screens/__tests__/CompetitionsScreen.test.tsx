import { act, fireEvent, render, within } from "@testing-library/react-native";
import React from "react";
import type { useWindowDimensions } from "react-native";
import { BETA_NOTICES } from "../../../../constants/betaNotices";
import { useWakeStore } from "../../../../stores/wake.store";
import { createMockScreenProps } from "../../../../utils/testUtils";
import { useCompetitionsLogic } from "../../hooks/useCompetitionsLogic";
import { CompetitionsScreen } from "../CompetitionsScreen";
import { settleFlashListAfterEach } from "../../../../__tests__/mocks/settleFlashList";

// Le date-picker natif → stub pour le rendu du calendrier dans la feuille de filtres.
jest.mock("@react-native-community/datetimepicker", () => "DateTimePicker");

// Mocks
jest.mock("../../hooks/useCompetitionsLogic");

// Cloche de notifs = React Query → hors périmètre de ce test (testée à part).
jest.mock("../../../../components/NotificationBell", () => ({
  NotificationBell: () => null,
}));

// Inline ThemeContext Mock
jest.mock("../../../../context/ThemeContext", () => ({
  ThemeProvider: require("../../../../__tests__/mocks/mockTheme")
    .MockThemeProvider,
  useTheme: require("../../../../__tests__/mocks/mockTheme").mockUseTheme,
}));

// The international list has its own tests (WdsfScreens.test.tsx).
jest.mock("../../components/WdsfEventsList", () => {
  const MockReact = require("react");
  const { Text } = require("react-native");
  return {
    WdsfEventsList: ({
      period,
      search,
      onOpen,
    }: {
      period: string;
      search: string;
      onOpen: (id: string) => void;
    }) =>
      MockReact.createElement(
        Text,
        { testID: "wdsf-list", onPress: () => onOpen("8805") },
        `${period}|${search}`,
      ),
  };
});

// The federal events have their own tests (FederalEventsList.test.tsx).
jest.mock("../../components/FederalEventTypeFilter", () => {
  const MockReact = require("react");
  const { Text } = require("react-native");
  return {
    FederalEventTypeFilter: ({
      onChange,
    }: {
      onChange: (type: string | null) => void;
    }) =>
      MockReact.createElement(
        Text,
        { onPress: () => onChange("Formation") },
        "type-filter",
      ),
  };
});
jest.mock("../../components/FederalEventsList", () => {
  const MockReact = require("react");
  const { Text } = require("react-native");
  return {
    FederalEventsList: ({
      search,
      type,
    }: {
      search: string;
      type: string | null;
    }) =>
      MockReact.createElement(
        Text,
        { testID: "federal-events" },
        `${search}/${type}`,
      ),
  };
});

// Mock FluidSegmentedTab
jest.mock("../../../../components/FluidSegmentedTab", () => {
  const MockReact = require("react");
  const { View, Text } = require("react-native");
  return {
    FluidSegmentedTab: ({
      options,
      activeValue,
      onChange,
    }: {
      options: Array<{ value: string; label: string }>;
      activeValue: string;
      onChange: (value: string) => void;
    }) => {
      return MockReact.createElement(
        View,
        {},
        options.map((opt: { value: string; label: string }) =>
          MockReact.createElement(
            Text,
            {
              key: opt.value,
              testID: `tab-${opt.value}`,
              onPress: () => onChange(opt.value),
            },
            opt.label + (activeValue === opt.value ? " (Active)" : ""),
          ),
        ),
      );
    },
  };
});

// Mock AppText
jest.mock("../../../../components/AppText");

// Mock Icons — Proxy renders any lucide icon as its name, so new icons
// (SlidersHorizontal, RotateCcw, Clock…) resolve without listing each one.
jest.mock("lucide-react-native", () => {
  const MockReact = require("react");
  const { Text } = require("react-native");
  return new Proxy(
    {},
    {
      get: (_target, name) => () =>
        MockReact.createElement(Text, {}, String(name)),
    },
  );
});

// Mock SafeAreaView
jest.mock("react-native-safe-area-context", () => {
  const MockReact = require("react");
  return {
    SafeAreaView: ({ children }: { children: React.ReactNode }) =>
      MockReact.createElement("SafeAreaView", {}, children),
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});

describe("CompetitionsScreen", () => {
  settleFlashListAfterEach();

  const mockState = {
    competitions: [],
    isRefreshing: false,
    isLoading: false,
    hasMore: false,
    scope: "ALL",
    statusFilter: "UPCOMING",
    searchQuery: "",
    theme: {
      background: "white",
      surface: "gray",
      text: "black",
      textSecondary: "gray",
      border: "lightgray",
      colors: { primary: "blue", background: "white" },
    },
    role: "LICENSEE",
    isGuest: false,
    userLocation: null,
    maxDistanceKm: null,
    datePeriod: "ALL",
    dateFrom: null,
    dateTo: null,
    styleFilter: new Set(),
    disciplineFilter: new Set(),
  };

  const mockActions = {
    setScope: jest.fn(),
    setStatusFilter: jest.fn(),
    setSearchQuery: jest.fn(),
    setMaxDistanceKm: jest.fn(),
    setDatePeriod: jest.fn(),
    setDateFrom: jest.fn(),
    setDateTo: jest.fn(),
    setStyleFilter: jest.fn(),
    setDisciplineFilter: jest.fn(),
    onRefresh: jest.fn().mockResolvedValue(undefined),
    loadMore: jest.fn().mockResolvedValue(undefined),
    onLoadMore: jest.fn().mockResolvedValue(undefined),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  const createTestProps = () =>
    createMockScreenProps("Competitions", undefined);

  it("switches to the WDSF international calendar and back (#1185)", async () => {
    (useCompetitionsLogic as jest.Mock).mockReturnValue({
      state: mockState,
      actions: mockActions,
    });
    const props = createTestProps();
    const screen = await render(
      <CompetitionsScreen
        {...(props as unknown as React.ComponentProps<
          typeof CompetitionsScreen
        >)}
      />,
    );
    expect(screen.queryByTestId("wdsf-list")).toBeNull();

    await fireEvent.press(screen.getByText("WDSF"));
    expect(screen.getByText("upcoming|")).toBeTruthy();
    expect(screen.queryByTestId("competitions-filter-button")).toBeNull();
    await fireEvent.press(screen.getByText("Passées"));
    await fireEvent.changeText(screen.getByTestId("wdsf-search"), "oslo");
    expect(screen.getByText("past|oslo")).toBeTruthy();
    // The French list keeps its own filters.
    expect(mockActions.setStatusFilter).not.toHaveBeenCalled();
    expect(mockActions.setSearchQuery).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId("wdsf-list"));
    expect(props.navigation.navigate).toHaveBeenCalledWith("WdsfEvent", {
      eventId: "8805",
    });

    await fireEvent.press(screen.getByText("FFD"));
    expect(screen.queryByTestId("wdsf-list")).toBeNull();
    expect(screen.getByTestId("competitions-filter-button")).toBeTruthy();
  });

  it.each([
    [844, true],
    [375, false],
  ])(
    "%s px high, the filters are pinned: %s (#1540)",
    async (height, pinned) => {
      const spy = jest
        .spyOn(
          jest.requireActual<{ default: typeof useWindowDimensions }>(
            "react-native/Libraries/Utilities/useWindowDimensions",
          ),
          "default",
        )
        .mockReturnValue({ width: 812, height, scale: 3, fontScale: 1 });
      (useCompetitionsLogic as jest.Mock).mockReturnValue({
        state: mockState,
        actions: mockActions,
      });
      const screen = await render(
        <CompetitionsScreen
          {...(createTestProps() as unknown as React.ComponentProps<
            typeof CompetitionsScreen
          >)}
        />,
      );
      const header = within(screen.getByTestId("pinned-header-content"));
      expect(header.queryByTestId("competitions-search") !== null).toBe(pinned);
      // Never lost, never twice.
      expect(screen.getAllByTestId("competitions-search")).toHaveLength(1);
      expect(screen.getByTestId("tab-WDSF")).toBeTruthy();
      spy.mockRestore();
    },
  );

  it("switches to the other federal events, apart from the competitions (#1443)", async () => {
    (useCompetitionsLogic as jest.Mock).mockReturnValue({
      state: mockState,
      actions: mockActions,
    });
    const screen = await render(
      <CompetitionsScreen
        {...(createTestProps() as unknown as React.ComponentProps<
          typeof CompetitionsScreen
        >)}
      />,
    );
    await fireEvent.press(screen.getByTestId("tab-EVENTS"));
    expect(screen.queryByTestId("competitions-filter-button")).toBeNull();
    expect(screen.queryByTestId("competitions-search")).toBeNull();
    await fireEvent.changeText(
      screen.getByTestId("federal-events-search"),
      "lyon",
    );
    await fireEvent.press(screen.getByText("type-filter"));
    expect(screen.getByTestId("federal-events")).toHaveTextContent(
      "lyon/Formation",
    );
    expect(mockActions.setSearchQuery).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByText("FFD"));
    expect(screen.queryByTestId("federal-events")).toBeNull();
    expect(screen.getByTestId("competitions-filter-button")).toBeTruthy();
  });

  it("renders correctly", async () => {
    (useCompetitionsLogic as jest.Mock).mockReturnValue({
      state: mockState,
      actions: mockActions,
    });

    const { getByText, getAllByText } = await render(
      <CompetitionsScreen {...createTestProps()} />,
    );

    // The screen title and the tab of the other federal events.
    expect(getAllByText("Événements")).toHaveLength(2);
    expect(getByText("Toutes (Active)")).toBeTruthy(); // Scope Tab
    expect(getByText("À venir (Active)")).toBeTruthy(); // Status Tab
  });

  it("shows the beta notice (informative only) with or without results", async () => {
    (useCompetitionsLogic as jest.Mock).mockReturnValue({
      state: mockState,
      actions: mockActions,
    });

    const { getByTestId, getByText } = await render(
      <CompetitionsScreen {...createTestProps()} />,
    );

    expect(getByTestId("competitions-beta-notice")).toBeTruthy();
    expect(getByText(BETA_NOTICES.competitions.message)).toBeTruthy();
  });

  it("offers « Charger plus » in the empty state once the auto-fetch budget is spent", async () => {
    (useCompetitionsLogic as jest.Mock).mockReturnValue({
      state: {
        ...mockState,
        competitions: [],
        hasMore: true,
        canLoadMoreManually: true,
      },
      actions: mockActions,
    });
    const { getByTestId } = await render(
      <CompetitionsScreen {...createTestProps()} />,
    );

    await fireEvent.press(getByTestId("competitions-load-more-button"));
    expect(mockActions.onLoadMore).toHaveBeenCalled();
  });

  it("hides « Charger plus » while the budget is not spent", async () => {
    (useCompetitionsLogic as jest.Mock).mockReturnValue({
      state: { ...mockState, competitions: [], canLoadMoreManually: false },
      actions: mockActions,
    });
    const { queryByTestId } = await render(
      <CompetitionsScreen {...createTestProps()} />,
    );
    expect(queryByTestId("competitions-load-more-button")).toBeNull();
  });

  it("displays different empty state messages pending on status filter", async () => {
    // Test LIVE empty state
    (useCompetitionsLogic as jest.Mock).mockReturnValue({
      state: { ...mockState, statusFilter: "LIVE", competitions: [] },
      actions: mockActions,
    });
    const { getByText, rerender } = await render(
      <CompetitionsScreen {...createTestProps()} />,
    );
    expect(getByText("Aucun direct")).toBeTruthy();

    // Test PAST empty state
    (useCompetitionsLogic as jest.Mock).mockReturnValue({
      state: { ...mockState, statusFilter: "PAST", competitions: [] },
      actions: mockActions,
    });
    await rerender(<CompetitionsScreen {...createTestProps()} />);
    expect(getByText("Historique vide")).toBeTruthy();
  });

  it('handles "FOR_ME" scope correctly', async () => {
    (useCompetitionsLogic as jest.Mock).mockReturnValue({
      state: { ...mockState, scope: "FOR_ME" },
      actions: mockActions,
    });

    const { getByText } = await render(
      <CompetitionsScreen {...createTestProps()} />,
    );
    expect(getByText("Pour moi (Active)")).toBeTruthy();
  });

  it("displays list of competitions and handles navigation", async () => {
    const competitions = [
      {
        id: "c1",
        title: "Comp A",
        date: new Date().toISOString(),
        location: "Paris",
        status: "UPCOMING",
      },
    ];

    const props = createTestProps();
    (useCompetitionsLogic as jest.Mock).mockReturnValue({
      state: { ...mockState, competitions },
      actions: mockActions,
    });

    const { getByText } = await render(<CompetitionsScreen {...props} />);

    expect(getByText("Comp A")).toBeTruthy();
    await fireEvent.press(getByText("Comp A"));

    expect(props.navigation.navigate).toHaveBeenCalledWith(
      "CompetitionDetail",
      {
        competitionId: "c1",
      },
    );
  });

  it("never claims « Non inscrit » (federation registrations are not visible)", async () => {
    const date = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
    const base = { date, location: "Paris", status: "UPCOMING" };
    const competitions = [
      { ...base, id: "c1", title: "Open", isEligible: true },
      {
        ...base,
        id: "c2",
        title: "Mine",
        isEligible: true,
        isRegistered: true,
      },
      { ...base, id: "c3", title: "Closed", isEligible: false },
    ];
    (useCompetitionsLogic as jest.Mock).mockReturnValue({
      state: { ...mockState, competitions },
      actions: mockActions,
    });

    const { getByText, queryByText } = await render(
      <CompetitionsScreen {...createTestProps()} />,
    );

    expect(queryByText("Non inscrit")).toBeNull();
    expect(getByText("Inscrit")).toBeTruthy();
    expect(getByText("Inéligible")).toBeTruthy();
  });

  it.each([
    ["to come", 7],
    ["past", -7],
  ])("says that a competition %s is cancelled (#1500)", async (_when, days) => {
    const inDays = (n: number) =>
      new Date(Date.now() + n * 24 * 3600 * 1000).toISOString();
    const cancelled = {
      id: "c4",
      title: "Open annulé",
      date: inDays(days),
      registrationDeadline: inDays(days - 2),
      location: "Paris",
      status: "CANCELLED",
      isEligible: false,
    };
    (useCompetitionsLogic as jest.Mock).mockReturnValue({
      state: { ...mockState, competitions: [cancelled] },
      actions: mockActions,
    });

    const { getByText, getByRole, queryByText } = await render(
      <CompetitionsScreen {...createTestProps()} />,
    );

    expect(getByText("ANNULÉE")).toBeTruthy();
    expect(
      getByRole("button", { name: /^Open annulé, annulée/i }),
    ).toBeTruthy();
    expect(queryByText("À VENIR")).toBeNull();
    expect(queryByText("Inéligible")).toBeNull();
    expect(queryByText(/^Inscriptions/)).toBeNull();
  });

  it.each(["STAFF", "ADMIN"])(
    "does not call a %s account ineligible: it never registers (#1465)",
    async (role) => {
      const closed = {
        id: "c3",
        title: "Closed",
        date: "2099-03-12T09:00:00.000Z",
        location: "Paris",
        status: "UPCOMING",
        isEligible: false,
      };
      (useCompetitionsLogic as jest.Mock).mockReturnValue({
        state: { ...mockState, role, competitions: [closed] },
        actions: mockActions,
      });

      const { getByText, queryByText } = await render(
        <CompetitionsScreen {...createTestProps()} />,
      );

      expect(getByText("Closed")).toBeTruthy();
      expect(queryByText("Inéligible")).toBeNull();
    },
  );

  it("message vide « Pour moi » (licencié) et « Les nôtres » (club)", async () => {
    // Licencié « Pour moi » à venir vide → rien d'ouvert à l'inscription.
    (useCompetitionsLogic as jest.Mock).mockReturnValue({
      state: { ...mockState, scope: "FOR_ME", competitions: [] },
      actions: mockActions,
    });
    const { getByText, queryByText, queryByTestId, rerender } = await render(
      <CompetitionsScreen {...createTestProps()} />,
    );
    expect(
      getByText(
        "Aucune compétition à venir ne vous est ouverte à l'inscription.",
      ),
    ).toBeTruthy();
    // Bêta : rappelle que les inscriptions FFD ne remontent pas dans l'app.
    expect(getByText(BETA_NOTICES.competitionsEmptyHint)).toBeTruthy();

    // « Passées » → ses inscriptions ; et plus d'onglet « Tout » (#1205).
    (useCompetitionsLogic as jest.Mock).mockReturnValue({
      state: {
        ...mockState,
        scope: "FOR_ME",
        statusFilter: "PAST",
        competitions: [],
      },
      actions: mockActions,
    });
    await rerender(<CompetitionsScreen {...createTestProps()} />);
    expect(
      getByText("Les compétitions où vous étiez inscrit s'afficheront ici."),
    ).toBeTruthy();
    expect(queryByText("Tout")).toBeNull();

    // Club « Les nôtres » vide → message dédié club.
    (useCompetitionsLogic as jest.Mock).mockReturnValue({
      state: { ...mockState, role: "CLUB", scope: "FOR_ME", competitions: [] },
      actions: mockActions,
    });
    await rerender(<CompetitionsScreen {...createTestProps()} />);
    expect(
      getByText("Votre club n'organise aucune compétition pour ce filtre."),
    ).toBeTruthy();
    expect(queryByTestId("competitions-empty-beta-hint")).toBeNull();
  });

  it("rend les cartes LIVE + club (badge organisateur, membres, distance)", async () => {
    const comps = [
      {
        id: "live1",
        title: "Live Comp",
        status: "LIVE",
        date: "2026-08-01T10:00:00.000Z",
        location: "Lyon",
        address: "Rue de la Danse",
        latitude: 45.7,
        longitude: 4.8,
        isOrganizedByMyClub: true,
        clubMembersRegisteredCount: 3,
      },
      {
        id: "up1",
        title: "Upcoming Comp",
        status: "UPCOMING",
        date: "2026-09-01T10:00:00.000Z",
        location: "Paris",
        latitude: 48.85,
        longitude: 2.35,
        registrationDeadline: "2026-08-25T00:00:00.000Z",
      },
    ];
    (useCompetitionsLogic as jest.Mock).mockReturnValue({
      state: {
        ...mockState,
        role: "CLUB",
        competitions: comps,
        userLocation: { latitude: 45.75, longitude: 4.85 },
      },
      actions: mockActions,
    });

    const { getByText } = await render(
      <CompetitionsScreen {...createTestProps()} />,
    );
    expect(getByText("Live Comp")).toBeTruthy();
    expect(getByText("Upcoming Comp")).toBeTruthy();
    expect(getByText("J'organise")).toBeTruthy();
    expect(getByText("3 membre(s) du club inscrit(s)")).toBeTruthy();
  });

  it("ouvre la feuille de filtres et applique discipline / style / distance / dates", async () => {
    (useCompetitionsLogic as jest.Mock).mockReturnValue({
      state: mockState,
      actions: mockActions,
    });

    const { getByTestId } = await render(
      <CompetitionsScreen {...createTestProps()} />,
    );

    await fireEvent.press(getByTestId("competitions-filter-button"));
    await fireEvent.press(getByTestId("competitions-filter-discipline-COUPLE"));
    // Labels are French, values stay the API's raw "Latin" / "Standard".
    expect(getByTestId("competitions-filter-style-Latin")).toHaveTextContent(
      "Latines",
    );
    expect(getByTestId("competitions-filter-style-Standard")).toHaveTextContent(
      "Standards",
    );
    await fireEvent.press(getByTestId("competitions-filter-style-Latin"));
    await fireEvent.changeText(
      getByTestId("competitions-filter-distance-custom"),
      "42",
    );
    await fireEvent.press(getByTestId("competitions-filter-distance-50"));
    await fireEvent.press(getByTestId("competitions-filter-period-MONTH"));
    await fireEvent.press(getByTestId("competitions-filter-date-from"));
    await fireEvent.press(getByTestId("competitions-filter-date-to"));

    expect(mockActions.setDisciplineFilter).toHaveBeenCalled();
    expect(mockActions.setStyleFilter).toHaveBeenCalled();
    expect(mockActions.setMaxDistanceKm).toHaveBeenCalledWith(42);
    expect(mockActions.setDatePeriod).toHaveBeenCalledWith("MONTH");
  });

  describe("loading indicators", () => {
    const competitions = [
      {
        id: "c1",
        title: "Comp A",
        date: new Date().toISOString(),
        location: "Paris",
        status: "UPCOMING",
      },
    ];

    afterEach(async () => {
      await act(() => {
        useWakeStore.setState({ waking: false, visible: false });
      });
    });

    it("shows a single spinner and no empty state on the initial load", async () => {
      (useCompetitionsLogic as jest.Mock).mockReturnValue({
        state: {
          ...mockState,
          isLoading: true,
          isLoadingMore: false,
          hasMore: true,
        },
        actions: mockActions,
      });

      const { getByTestId, queryByTestId, queryByText } = await render(
        <CompetitionsScreen {...createTestProps()} />,
      );

      expect(getByTestId("competitions-loading")).toBeTruthy();
      expect(queryByTestId("competitions-load-more")).toBeNull();
      // The "nothing found" message must not flash while pages are scanned.
      expect(queryByText("Aucune compétition")).toBeNull();
    });

    // (FlashList renders no footer under jest — the footer itself is driven by
    // `isLoadingMore` only, see ListFooter.)
    it("keeps the full-screen loader off when paginating under visible rows", async () => {
      (useCompetitionsLogic as jest.Mock).mockReturnValue({
        state: {
          ...mockState,
          competitions,
          isLoading: false,
          isLoadingMore: true,
          hasMore: true,
        },
        actions: mockActions,
      });

      const { queryByTestId } = await render(
        <CompetitionsScreen {...createTestProps()} />,
      );

      expect(queryByTestId("competitions-loading")).toBeNull();
    });

    it("hides its own loader while the wake overlay is displayed", async () => {
      await act(() => {
        useWakeStore.setState({ waking: true, visible: true });
      });
      (useCompetitionsLogic as jest.Mock).mockReturnValue({
        state: { ...mockState, isLoading: true, hasMore: true },
        actions: mockActions,
      });

      const { queryByTestId } = await render(
        <CompetitionsScreen {...createTestProps()} />,
      );

      expect(queryByTestId("competitions-loading")).toBeNull();
    });
  });
});

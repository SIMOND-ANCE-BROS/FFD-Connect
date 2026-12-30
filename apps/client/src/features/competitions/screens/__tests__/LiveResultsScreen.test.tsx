import {
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react-native";
import React from "react";
import { theme as tokens } from "../../../../theme";
import { createMockScreenProps } from "../../../../utils/testUtils";
import { useLiveResultsLogic } from "../../hooks/useLiveResultsLogic";
import * as announceModule from "../../../../utils/announce";
import {
  LiveResultsScreen,
  newResultsMessage,
  spokenRank,
} from "../LiveResultsScreen";

jest.mock("../../hooks/useLiveResultsLogic");
const mockIsFocused = jest.fn(() => true);
jest.mock("@react-navigation/native", () => ({
  useIsFocused: () => mockIsFocused(),
}));
jest.mock("../../../../utils/logger", () => ({
  createLogger: () => ({ error: jest.fn(), warn: jest.fn(), info: jest.fn() }),
}));

// Mock SectionList + RefreshControl to avoid cleanup timeout (virtualization internals)
jest.mock("react-native", () => {
  const RN = jest.requireActual<typeof import("react-native")>("react-native");
  const MockReact = require("react");
  const SectionListMock = ({
    sections,
    renderItem,
    renderSectionHeader,
    ListEmptyComponent,
    ListFooterComponent,
    refreshControl,
  }: {
    sections: Array<{ title: string; data: unknown[] }>;
    renderItem: (props: { item: unknown }) => React.ReactNode;
    renderSectionHeader: (props: { section: unknown }) => React.ReactNode;
    ListEmptyComponent?: React.ComponentType | React.ReactElement;
    ListFooterComponent?: React.ReactElement | null;
    refreshControl?: React.ReactElement;
  }) => (
    <RN.View testID="section-list-mock">
      {refreshControl}
      {sections.length === 0 && ListEmptyComponent
        ? MockReact.isValidElement(ListEmptyComponent)
          ? ListEmptyComponent
          : MockReact.createElement(ListEmptyComponent as React.ComponentType)
        : sections.map((s: { title: string; data: unknown[] }) => (
            <RN.View key={s.title}>
              {renderSectionHeader({ section: s })}
              {s.data.map((item: unknown, i: number) => {
                const itemId = (item as { id?: string }).id ?? String(i);
                return <RN.View key={itemId}>{renderItem({ item })}</RN.View>;
              })}
            </RN.View>
          ))}
      {ListFooterComponent}
    </RN.View>
  );
  return {
    ...RN,
    SectionList: SectionListMock,
    RefreshControl: ({
      onRefresh,
      refreshing,
    }: {
      onRefresh: () => void;
      refreshing: boolean;
    }) => (
      <RN.TouchableOpacity
        testID="refresh-control"
        onPress={onRefresh}
        disabled={refreshing}
      />
    ),
  };
});

// Mock minimal dependencies to avoid hangs
jest.mock("../../../../context/ThemeContext", () => ({
  useTheme: () => ({
    theme: {
      background: "#ffffff",
      text: "#111111",
      textSecondary: "#666666",
      primary: "#004481",
      surface: "#f7f7f7",
      border: "#e0e0e0",
      danger: "#d32f2f",
      success: "#2e7d32",
      successText: "#047857",
      dangerText: "#c81e1e",
      colors: { successDeep: "#047857" },
    },
    isDark: false,
  }),
}));

const mockUseLiveResultsLogic = useLiveResultsLogic as jest.MockedFunction<
  typeof useLiveResultsLogic
>;

describe("LiveResultsScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(async () => {
    await cleanup();
  });

  const createTestProps = () =>
    createMockScreenProps("LiveResults", { competitionId: "c1" });

  it("renders correctly with minimal mocks", async () => {
    mockUseLiveResultsLogic.mockReturnValue({
      state: {
        sections: [],
        refreshing: false,
        eventLabel: "",
        loadFailed: false,
      },
      actions: { loadResults: jest.fn() },
    });

    const { getByText } = await render(
      <LiveResultsScreen {...createTestProps()} />,
    );

    expect(getByText("Résultats")).toBeTruthy();
    expect(getByText("Aucun résultat publié")).toBeTruthy();
  });

  it("speaks of live updates only while the competition is live", async () => {
    mockUseLiveResultsLogic.mockReturnValue({
      state: {
        sections: [],
        refreshing: false,
        eventLabel: "",
        loadFailed: false,
      },
      actions: { loadResults: jest.fn() },
    });
    const { queryByText, unmount } = await render(
      <LiveResultsScreen {...createTestProps()} />,
    );
    expect(queryByText("Mises à jour en temps réel")).toBeNull();
    await unmount();

    const { getByText } = await render(
      <LiveResultsScreen
        {...createMockScreenProps("LiveResults", {
          competitionId: "c1",
          live: true,
        })}
      />,
    );
    expect(getByText("Résultats en direct")).toBeTruthy();
    expect(getByText("Mises à jour en temps réel")).toBeTruthy();
    expect(getByText("En attente de résultats")).toBeTruthy();
  });

  it("widens one event to the whole competition", async () => {
    mockUseLiveResultsLogic.mockReturnValue({
      state: {
        sections: [],
        refreshing: false,
        eventLabel: "",
        loadFailed: false,
      },
      actions: { loadResults: jest.fn() },
    });
    const props = createMockScreenProps("LiveResults", {
      competitionId: "c1",
      eventId: "e1",
      eventLabel: "Latines · Senior III",
      loadFailed: false,
    });
    const { getByText } = await render(<LiveResultsScreen {...props} />);

    // Even without any result, the screen says which event it is about.
    expect(getByText("Latines · Senior III")).toBeTruthy();

    await fireEvent.press(getByText("Toutes les épreuves"));
    // A screen of its own: it opens at the top and Back returns here (#1399).
    expect(props.navigation.push).toHaveBeenCalledWith("LiveResults", {
      competitionId: "c1",
    });
  });

  it("renders results grouped by round", async () => {
    const mockLoadResults = jest.fn();
    mockUseLiveResultsLogic.mockReturnValue({
      state: {
        sections: [
          {
            key: "finale",
            title: "Finale",
            subtitle: "",
            data: [
              {
                id: "r1",
                eventId: "e1",
                round: "Finale",
                ranking: 1,
                details: { participant: "Martin", status: "QUALIFIED" },
                event: {
                  id: "e1",
                  competitionId: "c1",
                  category: "Latin",
                  level: "A",
                  ageGroup: "Adult",
                },
              },
            ],
          },
        ],
        refreshing: false,
        eventLabel: "LATIN - A",
        loadFailed: false,
      },
      actions: { loadResults: mockLoadResults },
    });

    const { getByText } = await render(
      <LiveResultsScreen {...createTestProps()} />,
    );

    expect(getByText("Finale")).toBeTruthy();
    expect(getByText("Martin")).toBeTruthy();
    expect(getByText("QUALIFIÉ")).toBeTruthy();
  });

  it("calls goBack when back button is pressed", async () => {
    const props = createTestProps();
    mockUseLiveResultsLogic.mockReturnValue({
      state: {
        sections: [],
        refreshing: false,
        eventLabel: "",
        loadFailed: false,
      },
      actions: { loadResults: jest.fn() },
    });

    const { getByTestId } = await render(<LiveResultsScreen {...props} />);

    await fireEvent.press(getByTestId("back-button"));
    expect(props.navigation.goBack).toHaveBeenCalled();
  });

  it("never says there is no result when they could not be read (#1404)", async () => {
    const loadResults = jest.fn().mockResolvedValue(undefined);
    mockUseLiveResultsLogic.mockReturnValue({
      state: {
        sections: [],
        refreshing: false,
        eventLabel: "",
        loadFailed: true,
      },
      actions: { loadResults },
    });

    const { getByText, queryByText } = await render(
      <LiveResultsScreen {...createTestProps()} />,
    );

    expect(getByText("Résultats non chargés")).toBeTruthy();
    expect(queryByText("Aucun résultat publié")).toBeNull();
    await fireEvent.press(getByText("Réessayer"));
    expect(loadResults).toHaveBeenCalled();
  });

  it("stops polling while another screen covers it", async () => {
    mockUseLiveResultsLogic.mockReturnValue({
      state: {
        sections: [],
        refreshing: false,
        eventLabel: "",
        loadFailed: false,
      },
      actions: { loadResults: jest.fn() },
    });
    mockIsFocused.mockReturnValueOnce(false);

    await render(
      <LiveResultsScreen
        {...createMockScreenProps("LiveResults", {
          competitionId: "c1",
          live: true,
        })}
      />,
    );

    expect(mockUseLiveResultsLogic).toHaveBeenNthCalledWith(1, {
      competitionId: "c1",
      eventId: undefined,
      live: false,
    });
  });

  it("passes competitionId to useLiveResultsLogic", async () => {
    const mockLoadResults = jest.fn();
    mockUseLiveResultsLogic.mockReturnValue({
      state: {
        sections: [],
        refreshing: false,
        eventLabel: "",
        loadFailed: false,
      },
      actions: { loadResults: mockLoadResults },
    });

    await render(<LiveResultsScreen {...createTestProps()} />);

    expect(mockUseLiveResultsLogic).toHaveBeenCalledWith({
      competitionId: "c1",
      eventId: undefined,
      live: false,
    });
  });

  it("renders podium rankings with trophies", async () => {
    mockUseLiveResultsLogic.mockReturnValue({
      state: {
        sections: [
          {
            title: "Round 1",
            data: [
              {
                id: "1",
                eventId: "e1",
                round: "R1",
                ranking: 1,
                details: { participant: "Winner" },
              },
              {
                id: "2",
                eventId: "e1",
                round: "R1",
                ranking: 2,
                details: { participant: "Second" },
              },
              {
                id: "3",
                eventId: "e1",
                round: "R1",
                ranking: 3,
                details: { participant: "Third" },
              },
            ],
          },
        ],
        refreshing: false,
        eventLabel: "",
        loadFailed: false,
      },
      actions: { loadResults: jest.fn() },
    });

    const { getByText } = await render(
      <LiveResultsScreen {...createTestProps()} />,
    );

    expect(getByText("Winner")).toBeTruthy();
    expect(getByText("Second")).toBeTruthy();
    expect(getByText("Third")).toBeTruthy();
  });

  // Verrouille le mapping couleur médaille (source unique : utils/podium.ts) :
  // rang 1/2/3 → or/argent/bronze via les tokens du thème. Sans statut, le
  // badge de rang prend la couleur médaille, le numéro à droite l'encre texte.
  it("locks the medal colour mapping (1/2/3 -> gold/silver/bronze tokens)", async () => {
    mockUseLiveResultsLogic.mockReturnValue({
      state: {
        sections: [
          {
            key: "finale",
            title: "Finale",
            subtitle: "",
            data: [
              {
                id: "1",
                eventId: "e1",
                round: "R1",
                ranking: 1,
                details: { participant: "First" },
              },
              {
                id: "2",
                eventId: "e1",
                round: "R1",
                ranking: 2,
                details: { participant: "Second" },
              },
              {
                id: "3",
                eventId: "e1",
                round: "R1",
                ranking: 3,
                details: { participant: "Third" },
              },
            ],
          },
        ],
        refreshing: false,
        eventLabel: "",
        loadFailed: false,
      },
      actions: { loadResults: jest.fn() },
    });

    const { getByText, toJSON } = await render(
      <LiveResultsScreen {...createTestProps()} />,
    );

    // The medal colours fill the rank badges; the rank number beside them uses
    // the text ink (a medal colour as text was 1.4:1 on white, #837).
    const tree = JSON.stringify(toJSON());
    for (const medal of [
      tokens.colors.gold,
      tokens.colors.silver,
      tokens.colors.bronze,
    ]) {
      expect(tree).toContain(`"backgroundColor":"${medal}"`);
    }
    expect(getByText("1")).toHaveStyle({ color: "#111111" });
    expect(getByText("2")).toHaveStyle({ color: "#111111" });
    expect(getByText("3")).toHaveStyle({ color: "#111111" });
  });

  it("renders qualified and eliminated statuses properly", async () => {
    mockUseLiveResultsLogic.mockReturnValue({
      state: {
        sections: [
          {
            title: "Round 1",
            data: [
              {
                id: "q",
                eventId: "e1",
                round: "R1",
                ranking: 5,
                details: { participant: "Qualified", status: "QUALIFIED" },
              },
              {
                id: "e",
                eventId: "e1",
                round: "R1",
                ranking: 10,
                details: {
                  participant: "Eliminated",
                  status: "ELIMINATED",
                  marks: 2,
                },
              },
            ],
          },
        ],
        refreshing: false,
        eventLabel: "",
        loadFailed: false,
      },
      actions: { loadResults: jest.fn() },
    });

    const { getByText } = await render(
      <LiveResultsScreen {...createTestProps()} />,
    );

    expect(getByText("QUALIFIÉ")).toBeTruthy();
    expect(getByText("ÉLIMINÉ")).toBeTruthy();
    expect(getByText("2 croix")).toBeTruthy();
    expect(getByText("Q")).toBeTruthy();
    expect(getByText("X")).toBeTruthy();
  });

  it("renders empty state when no sections", async () => {
    mockUseLiveResultsLogic.mockReturnValue({
      state: {
        sections: [],
        refreshing: false,
        eventLabel: "",
        loadFailed: false,
      },
      actions: { loadResults: jest.fn() },
    });

    await render(<LiveResultsScreen {...createTestProps()} />);

    expect(screen.getByText("Aucun résultat publié")).toBeTruthy();
    expect(
      screen.getByText(/Les résultats de cette compétition ne sont pas/),
    ).toBeTruthy();
  });

  it("triggers onRefresh when pulled", async () => {
    const mockLoadResults = jest.fn().mockResolvedValue(undefined);
    mockUseLiveResultsLogic.mockReturnValue({
      state: {
        sections: [
          {
            title: "S1",
            data: [
              {
                id: "1",
                eventId: "e1",
                round: "R1",
                ranking: 1,
                details: { participant: "P1" },
              },
            ],
          },
        ],
        refreshing: false,
        eventLabel: "",
        loadFailed: false,
      },
      actions: { loadResults: mockLoadResults },
    });

    const { getByTestId } = await render(
      <LiveResultsScreen {...createTestProps()} />,
    );

    await fireEvent.press(getByTestId("refresh-control"));
    expect(mockLoadResults).toHaveBeenCalled();
  });

  describe("screen reader (#22)", () => {
    const result = (
      id: string,
      ranking: number,
      details: Record<string, unknown>,
    ) => ({ id, eventId: "e1", round: "Finale", ranking, details });

    const mockSections = (data: ReturnType<typeof result>[]) =>
      mockUseLiveResultsLogic.mockReturnValue({
        state: {
          sections: [{ key: "finale", title: "Finale", subtitle: "", data }],
          refreshing: false,
          eventLabel: "",
          loadFailed: false,
        },
        actions: { loadResults: jest.fn() },
      });

    it.each([
      [1, 2],
      [2, 1],
    ])(
      "at text scale %s, shows a rank off the podium %s time(s)",
      async (fontScale, times) => {
        const spy = jest
          .spyOn(
            // The mock above, whose copy the screen reads.
            jest.requireMock<typeof import("react-native")>("react-native"),
            "useWindowDimensions",
          )
          .mockReturnValue({ width: 390, height: 844, scale: 3, fontScale });
        mockSections([result("a", 128, { participant: "Couple Martin" })]);
        const { getAllByText } = await render(
          <LiveResultsScreen {...createTestProps()} />,
        );
        expect(getAllByText("#128")).toHaveLength(times);
        spy.mockRestore();
      },
    );

    it("reads each result as one sentence and the round as a heading", async () => {
      mockSections([
        result("a", 1, { participant: "Couple Martin" }),
        result("b", 5, { participant: "Durand", status: "QUALIFIED" }),
        result("c", 9, {
          participant: "Petit",
          status: "ELIMINATED",
          marks: 2,
        }),
      ]);

      const { getByLabelText, getByRole } = await render(
        <LiveResultsScreen {...createTestProps()} />,
      );

      expect(getByRole("header", { name: "Finale" })).toBeTruthy();
      expect(getByLabelText("Martin, 1re place").props.testID).toBe(
        "live-result-a",
      );
      expect(getByLabelText("Durand, qualifié, 5e place")).toBeTruthy();
      expect(getByLabelText("Petit, éliminé, 2 croix")).toBeTruthy();
    });

    it("announces new results once per refresh, never on the first load", async () => {
      const spy = jest
        .spyOn(announceModule, "announce")
        .mockImplementation(() => {});
      mockSections([result("a", 1, { participant: "Martin" })]);
      const { rerender } = await render(
        <LiveResultsScreen {...createTestProps()} />,
      );
      expect(spy).not.toHaveBeenCalled();

      mockSections([
        result("a", 1, { participant: "Martin" }),
        result("b", 2, { participant: "Durand" }),
        result("c", 3, { participant: "Petit" }),
      ]);
      await rerender(<LiveResultsScreen {...createTestProps()} />);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy).toHaveBeenCalledWith("2 nouveaux résultats");
      spy.mockRestore();
    });

    it("shows and reads the bib and club of a couple", async () => {
      mockSections([
        result("a", 2, { participant: "Martin", bib: "12", club: "Club Test" }),
      ]);
      const { getByText, getByLabelText } = await render(
        <LiveResultsScreen {...createTestProps()} />,
      );
      expect(getByText("Dossard 12 · Club Test")).toBeTruthy();
      expect(
        getByLabelText("Martin, 2e place, Dossard 12 · Club Test"),
      ).toBeTruthy();
    });

    it("spells helper labels in French", () => {
      expect(spokenRank(1)).toBe("1re place");
      expect(spokenRank(3)).toBe("3e place");
      expect(newResultsMessage(1)).toBe("1 nouveau résultat");
    });
  });
});

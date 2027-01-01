/**
 * MSW Integration Tests for CareerScreen
 *
 * Vérifie le comportement de CareerScreen selon les réponses API :
 * - Affichage des partenariats / inscriptions / résultats
 * - État loading puis rendu des données
 * - Gestion des erreurs API (500)
 * - Réponse vide (carrière sans données)
 */
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { http, HttpResponse } from "msw";
import React from "react";
import { server } from "../../../../mocks/msw/server";
import { mockCareer } from "../../../../mocks/msw/handlers";
import { createMockScreenProps } from "../../../../utils/testUtils";
import {
  BackendService,
  type CareerSearchMember,
} from "../../../../services/BackendService";
import { CareerScreen } from "../CareerScreen";
import { useWakeStore } from "../../../../stores/wake.store";
import { useCapabilityStore } from "../../../../stores/capability.store";

// ─── Mock hooks & contexts ────────────────────────────────────────────────────

jest.mock("../../hooks/useCareerLogic");
jest.mock("../../hooks/useCareerUserLogic");
jest.mock("../../hooks/usePartnerRequests");
jest.mock("../../hooks/useMyClubMemberships");

jest.mock("../../../../context/ThemeContext", () => ({
  useTheme: () =>
    (
      require("../../../../__tests__/mocks/mockTheme") as typeof import("../../../../__tests__/mocks/mockTheme")
    ).mockUseTheme(),
  ThemeProvider: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock(
  "../../context/AuthContext",
  () => ({
    useAuthRepository: () => ({
      getAuthConfig: jest.fn().mockResolvedValue({
        authToken: "mock-token",
        isLoggedIn: true,
        role: "LICENSEE",
      }),
    }),
  }),
  { virtual: true },
);

jest.mock("../../../../features/auth/context/AuthContext", () => {
  // One object for all renders, like the real context.
  const auth = {
    getAuthConfig: () =>
      Promise.resolve({
        authToken: "mock-token",
        isLoggedIn: true,
        role: "LICENSEE",
      }),
  };
  return { useAuthRepository: () => auth };
});

jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useNavigation: () =>
    (
      require("../../../../__tests__/mocks/mockNavigation") as typeof import("../../../../__tests__/mocks/mockNavigation")
    ).mockNavigation,
}));

// ─── Mock UI components ───────────────────────────────────────────────────────

jest.mock("../../../../components/AppText");

// NotificationBell relies on React Query (unread count) — out of scope here.
jest.mock("../../../../components/NotificationBell", () => ({
  NotificationBell: () => null,
}));

// Same for the way into the partner search (#8): it has its own tests.
jest.mock("../../../partner-search/components/PartnerSearchEntry", () => {
  const { Text } = require("react-native");
  return {
    PartnerSearchEntry: ({ onPress }: { onPress: () => void }) => (
      <Text onPress={onPress}>SearchEntry</Text>
    ),
  };
});

jest.mock("lucide-react-native", () => {
  const { Text } = require("react-native");
  return {
    Award: () => <Text>Award</Text>,
    Bell: () => <Text>Bell</Text>,
    BookOpen: () => <Text>BookOpen</Text>,
    Calendar: () => <Text>Calendar</Text>,
    ChevronRight: () => <Text>ChevronRight</Text>,
    MapPin: () => <Text>MapPin</Text>,
    Search: () => <Text>Search</Text>,
    Trophy: () => <Text>Trophy</Text>,
    User: () => <Text>User</Text>,
    UserPlus: () => <Text>UserPlus</Text>,
    Users: () => <Text>Users</Text>,
    X: () => <Text>X</Text>,
  };
});

jest.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

// ─── Shared setup ─────────────────────────────────────────────────────────────

const { useCareerLogic } = require("../../hooks/useCareerLogic") as {
  useCareerLogic: jest.Mock;
};

const { usePartnerRequests } = require("../../hooks/usePartnerRequests") as {
  usePartnerRequests: jest.Mock;
};

const { useMyClubMemberships } =
  require("../../hooks/useMyClubMemberships") as {
    useMyClubMemberships: jest.Mock;
  };

const makePartnerRequestsState = (overrides = {}) => ({
  requests: { sent: [], received: [] },
  isLoading: false,
  refetch: jest.fn().mockResolvedValue(undefined),
  createRequest: jest.fn(),
  respondToRequest: jest.fn().mockResolvedValue({}),
  cancelRequest: jest.fn().mockResolvedValue({}),
  busyId: null,
  ...overrides,
});

beforeEach(() => {
  usePartnerRequests.mockReturnValue(makePartnerRequestsState());
  useMyClubMemberships.mockReturnValue({
    campaigns: [],
    refetch: jest.fn().mockResolvedValue(undefined),
    choose: jest.fn(),
  });
});

const makeCareerState = (overrides = {}) => ({
  partnerships: mockCareer.partnerships,
  registrations: mockCareer.registrations,
  results: mockCareer.results,
  loading: false,
  isFirstLoad: false,
  refreshing: false,
  loadError: false,
  refresh: jest.fn(),
  ...overrides,
});

const props = createMockScreenProps<"Career">({} as never);

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("CareerScreen (MSW)", () => {
  it("affiche les données de carrière quand l'API répond avec succès", async () => {
    useCareerLogic.mockReturnValue(makeCareerState());

    const { getByText } = await render(<CareerScreen {...props} />);

    await waitFor(() => {
      expect(getByText("Carrière")).toBeTruthy();
    });
  });

  it("affiche 'Carrière' comme titre", async () => {
    useCareerLogic.mockReturnValue(makeCareerState());

    const { getByText } = await render(<CareerScreen {...props} />);

    await waitFor(() => {
      expect(getByText("Carrière")).toBeTruthy();
    });
  });

  it("affiche la section Partenariats", async () => {
    useCareerLogic.mockReturnValue(makeCareerState());

    const { getByText } = await render(<CareerScreen {...props} />);

    await waitFor(() => {
      expect(getByText("Partenariats")).toBeTruthy();
    });
  });

  it("offers a retry after a failed load, and never claims the career is empty", async () => {
    const refresh = jest.fn().mockResolvedValue(undefined);
    useCareerLogic.mockReturnValue(
      makeCareerState({
        partnerships: [],
        registrations: [],
        results: [],
        loadError: true,
        refresh,
      }),
    );

    const screen = await render(<CareerScreen {...props} />);

    expect(
      screen.getByText("Votre carrière n’a pas pu être chargée."),
    ).toBeTruthy();
    expect(screen.queryByText(/^Aucun/)).toBeNull();

    await fireEvent.press(screen.getByTestId("career-retry"));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("dates the copy shown without network, and says the partners are missing (#1542)", async () => {
    useCareerLogic.mockReturnValue(
      makeCareerState({
        partnerships: [],
        loadError: true,
        savedAt: Date.parse("2027-01-01T17:30:00.000Z"),
      }),
    );
    const screen = await render(<CareerScreen {...props} />);
    expect(
      screen.getByText(
        "Voici votre carrière telle qu’elle était le 1 janv. 2027 à 18:30. Les partenaires reviendront avec le réseau.",
      ),
    ).toBeTruthy();
  });

  describe("without couples in the disciplines (#1026)", () => {
    const REQUEST = {
      id: "q1",
      status: "PENDING_PARTNER",
      createdAt: "2026-12-01T10:00:00.000Z",
      partnerLicenseNumber: "FFD-2",
      partner: null,
      requester: { firstName: "Léa", lastName: "Martin" },
      requesterClubName: "Danse Club",
    };
    beforeEach(() => useCapabilityStore.setState({ capabilities: [] }));
    afterEach(() => useCapabilityStore.setState({ capabilities: null }));

    it("hides the partnerships of a dancer who has none", async () => {
      useCareerLogic.mockReturnValue(makeCareerState({ partnerships: [] }));
      const screen = await render(<CareerScreen {...props} />);
      expect(screen.getByText("Carrière")).toBeTruthy();
      expect(screen.queryByText("Partenariats")).toBeNull();
    });

    it.each(["sent", "received"])("shows a request %s", async (side) => {
      const requests = { sent: [], received: [], [side]: [REQUEST] };
      usePartnerRequests.mockReturnValue(
        makePartnerRequestsState({ requests }),
      );
      useCareerLogic.mockReturnValue(makeCareerState({ partnerships: [] }));
      const screen = await render(<CareerScreen {...props} />);
      expect(screen.getByText("Partenariats")).toBeTruthy();
    });

    it("keeps existing partnerships visible", async () => {
      useCareerLogic.mockReturnValue(makeCareerState());
      const screen = await render(<CareerScreen {...props} />);
      expect(screen.getByText("Partenariats")).toBeTruthy();
    });
  });

  it("affiche un ActivityIndicator pendant le chargement", async () => {
    useCareerLogic.mockReturnValue(
      makeCareerState({
        loading: true,
        isFirstLoad: true,
        partnerships: [],
        registrations: [],
        results: [],
      }),
    );

    const { getByTestId } = await render(<CareerScreen {...props} />);

    // Le loading spinner doit être présent quand loading=true et pas de données
    await waitFor(() => {
      expect(getByTestId("career-loading")).toBeTruthy();
    });
  });

  // Beta feedback: two stacked spinners on first load (the RefreshControl
  // was bound to `loading` on top of the screen loader).
  it("n'affiche qu'un seul loader au premier chargement", async () => {
    useCareerLogic.mockReturnValue(
      makeCareerState({
        loading: true,
        isFirstLoad: true,
        partnerships: [],
        registrations: [],
        results: [],
      }),
    );

    const { getAllByTestId, getByTestId } = await render(
      <CareerScreen {...props} />,
    );

    expect(getAllByTestId("career-loading")).toHaveLength(1);
    expect(
      getByTestId("career-scroll").props.refreshControl.props.refreshing,
    ).toBe(false);
  });

  it("lie le RefreshControl au pull-to-refresh uniquement", async () => {
    useCareerLogic.mockReturnValue(makeCareerState({ refreshing: true }));

    const { getByTestId, queryByTestId } = await render(
      <CareerScreen {...props} />,
    );

    expect(
      getByTestId("career-scroll").props.refreshControl.props.refreshing,
    ).toBe(true);
    expect(queryByTestId("career-loading")).toBeNull();
  });

  // Review finding: pull-to-refresh on an empty career used to show both the
  // RefreshControl spinner and the full-screen loader.
  it("n'affiche pas le loader plein écran sur un pull-to-refresh d'une carrière vide", async () => {
    useCareerLogic.mockReturnValue(
      makeCareerState({
        loading: true,
        isFirstLoad: false,
        refreshing: true,
        partnerships: [],
        registrations: [],
        results: [],
      }),
    );

    const { getByTestId, queryByTestId } = await render(
      <CareerScreen {...props} />,
    );

    expect(queryByTestId("career-loading")).toBeNull();
    expect(
      getByTestId("career-scroll").props.refreshControl.props.refreshing,
    ).toBe(true);
  });

  it("masque son loader pendant l'overlay de réveil du backend", async () => {
    useWakeStore.setState({ waking: true, visible: true });
    useCareerLogic.mockReturnValue(
      makeCareerState({
        loading: true,
        isFirstLoad: true,
        partnerships: [],
        registrations: [],
        results: [],
      }),
    );

    try {
      const { queryByTestId } = await render(<CareerScreen {...props} />);
      expect(queryByTestId("career-loading")).toBeNull();
    } finally {
      // Still mounted and subscribed to the wake store: reset it inside act.
      await act(async () => {
        useWakeStore.setState({ waking: false, visible: false });
      });
    }
  });

  it("affiche les sections vides si l'API retourne une carrière vide", async () => {
    server.use(
      http.get("http://localhost:3000/career/me", () => {
        return HttpResponse.json({
          partnerships: [],
          registrations: [],
          results: [],
        });
      }),
    );

    useCareerLogic.mockReturnValue(
      makeCareerState({ partnerships: [], registrations: [], results: [] }),
    );

    const { getByText } = await render(<CareerScreen {...props} />);

    await waitFor(() => {
      expect(getByText("Carrière")).toBeTruthy();
    });
  });

  it("gère une erreur 500 de l'API sans planter", async () => {
    server.use(
      http.get("http://localhost:3000/career/me", () => {
        return HttpResponse.json(
          { message: "Internal server error" },
          { status: 500 },
        );
      }),
    );

    useCareerLogic.mockReturnValue(
      makeCareerState({
        partnerships: [],
        registrations: [],
        results: [],
        loading: false,
      }),
    );

    const { getByText } = await render(<CareerScreen {...props} />);

    await waitFor(() => {
      expect(getByText("Carrière")).toBeTruthy();
    });
  });

  it("affiche le contenu des partenariats quand ils existent", async () => {
    useCareerLogic.mockReturnValue(makeCareerState());

    const { getByText } = await render(<CareerScreen {...props} />);

    await waitFor(() => {
      // Partner firstName from mockCareer
      expect(getByText(/Partner/i)).toBeTruthy();
    });
  });

  it("affiche les sections d'inscriptions et résultats", async () => {
    useCareerLogic.mockReturnValue(makeCareerState());

    const { getAllByText } = await render(<CareerScreen {...props} />);

    await waitFor(() => {
      const matches = getAllByText(/Championnats|Latin|Adulte|Compétitions/i);
      expect(matches.length).toBeGreaterThan(0);
    });
  });

  // ─── Podium palmarès (#136 / PR #688) ─────────────────────────────────────
  // Régression : le palmarès du licencié lui-même (CareerScreen) applique les
  // badges podium via getPodiumStyle, mais seul ViewCareerScreen était couvert.
  // On isole un seul résultat (partenariats/inscriptions vides) pour que le
  // seul nœud texte "1"/"7" soit le numéro de rang du badge.
  const makePodiumResult = (ranking: number) => ({
    id: `res-${ranking}`,
    eventId: "e1",
    round: "Finale",
    ranking,
    participantLabel: null,
    totalParticipants: 12,
    event: { id: "e1", category: "Latin", ageGroup: "Adulte", level: null },
    competition: {
      id: "c1",
      title: "Grand Prix",
      date: "2025-05-01",
      location: "Paris",
      status: "PUBLISHED",
    },
  });

  it("affiche un trophée (comme les Résultats) pour un rang podium", async () => {
    useCareerLogic.mockReturnValue(
      makeCareerState({
        partnerships: [],
        registrations: [],
        results: [makePodiumResult(1)],
      }),
    );

    const { getByText, queryByText } = await render(
      <CareerScreen {...props} />,
    );

    // Décision fondateur (QA beta) : le badge podium doit être identique à
    // l'écran Résultats → icône trophée à la place du numéro de rang.
    await waitFor(() => {
      expect(getByText("Trophy")).toBeTruthy();
    });
    // Le numéro n'est plus rendu dans le badge podium (remplacé par le trophée).
    expect(queryByText("1")).toBeNull();
  });

  it("shows the 30 latest results, then all of them on demand (#1532)", async () => {
    const results = Array.from({ length: 31 }, (_, i) => ({
      ...makePodiumResult(5),
      id: `r${i}`,
      round: `Manche ${i + 1}`,
    }));
    useCareerLogic.mockReturnValue(
      makeCareerState({ partnerships: [], registrations: [], results }),
    );
    const screen = await render(<CareerScreen {...props} />);
    expect(screen.getByText(/Manche 30 /)).toBeTruthy();
    expect(screen.queryByText(/Manche 31 /)).toBeNull();

    await fireEvent.press(screen.getByText("Afficher les 31 résultats"));
    expect(screen.getByText(/Manche 31 /)).toBeTruthy();
    expect(screen.queryByText("Afficher les 31 résultats")).toBeNull();
  });

  it("offers no button up to 30 results", async () => {
    const results = Array.from({ length: 30 }, (_, i) => ({
      ...makePodiumResult(5),
      id: `r${i}`,
    }));
    useCareerLogic.mockReturnValue(
      makeCareerState({ partnerships: [], registrations: [], results }),
    );
    const screen = await render(<CareerScreen {...props} />);
    expect(screen.queryByText(/^Afficher les/)).toBeNull();
  });

  it.each([
    [1, "1er sur 12"],
    [2, "2e sur 12"],
  ])("écrit le rang %i « %s »", async (ranking, label) => {
    useCareerLogic.mockReturnValue(
      makeCareerState({
        partnerships: [],
        registrations: [],
        results: [makePodiumResult(ranking)],
      }),
    );

    const { findByText, getByLabelText } = await render(
      <CareerScreen {...props} />,
    );

    expect(await findByText(label)).toBeTruthy();
    expect(getByLabelText(new RegExp(`classé ${label}`))).toBeTruthy();
  });

  it("garde le badge blanc-sur-primary hors podium (rang > 3)", async () => {
    useCareerLogic.mockReturnValue(
      makeCareerState({
        partnerships: [],
        registrations: [],
        results: [makePodiumResult(7)],
      }),
    );

    const { getByText } = await render(<CareerScreen {...props} />);

    await waitFor(() => {
      expect(getByText("7")).toHaveStyle({ color: "#FFFFFF" });
    });
  });

  // Le badge podium affiche désormais un trophée (parité avec l'écran
  // Résultats) ; hors podium, on garde le numéro avec le poids historique du
  // variant h3 (aucune prop weight). Le mock d'AppText retransmet `weight`.
  it("trophée sur le podium, numéro au poids h3 historique hors podium", async () => {
    useCareerLogic.mockReturnValue(
      makeCareerState({
        partnerships: [],
        registrations: [],
        results: [makePodiumResult(1), makePodiumResult(5)],
      }),
    );

    const { getByText, queryByText } = await render(
      <CareerScreen {...props} />,
    );

    await waitFor(() => {
      expect(getByText("5")).toBeTruthy();
    });
    // Podium (rang 1) : trophée, aucun numéro dans le badge.
    expect(getByText("Trophy")).toBeTruthy();
    expect(queryByText("1")).toBeNull();
    // Hors podium (rang 5) : pas de surcharge de poids → look h3 historique.
    expect(getByText("5").props.weight).toBeUndefined();
  });

  // Navigation depuis le palmarès (#699 / QA beta) : une ligne de résultat
  // ouvre les RÉSULTATS de la compétition (route LiveResults) via le stack
  // parent (getParent().navigate), en miroir de ViewCareerScreen.
  it("ouvre les résultats (LiveResults) au press d'une ligne de résultat", async () => {
    const parentNavigate = jest.fn();
    (props.navigation.getParent as unknown as jest.Mock).mockReturnValue({
      navigate: parentNavigate,
    });

    useCareerLogic.mockReturnValue(
      makeCareerState({
        partnerships: [],
        registrations: [],
        results: [makePodiumResult(3)],
      }),
    );

    const { getByText } = await render(<CareerScreen {...props} />);

    await waitFor(() => {
      expect(getByText("Grand Prix")).toBeTruthy();
    });

    await fireEvent.press(getByText("Grand Prix"));

    expect(parentNavigate).toHaveBeenCalledWith("LiveResults", {
      competitionId: "c1",
    });
  });

  // ─── Demandes de couple (#875) ────────────────────────────────────────────

  it("propose la demande d'ajout du partenaire sans partenariat", async () => {
    useCareerLogic.mockReturnValue(makeCareerState({ partnerships: [] }));

    const { getByText, getByTestId, queryByText } = await render(
      <CareerScreen {...props} />,
    );

    expect(getByText("Aucun partenaire enregistré.")).toBeTruthy();
    expect(queryByText(/Votre club déclare les couples/)).toBeNull();
    expect(getByTestId("partner-request-open")).toBeTruthy();
  });

  it("garde la demande disponible avec des partenariats (changement de partenaire)", async () => {
    useCareerLogic.mockReturnValue(makeCareerState());

    const { getByTestId } = await render(<CareerScreen {...props} />);

    expect(getByTestId("partner-request-open")).toBeTruthy();
  });

  it("affiche les demandes envoyées et reçues", async () => {
    useCareerLogic.mockReturnValue(makeCareerState({ partnerships: [] }));
    usePartnerRequests.mockReturnValue(
      makePartnerRequestsState({
        requests: {
          sent: [
            {
              id: "s1",
              partnerLicenseNumber: "FFD-2",
              status: "PENDING_PARTNER",
              createdAt: "2026-12-01T10:00:00.000Z",
              partner: null,
            },
          ],
          received: [
            {
              id: "r1",
              status: "PENDING_PARTNER",
              createdAt: "2026-12-01T10:00:00.000Z",
              requester: { firstName: "Léa", lastName: "Martin" },
              requesterClubName: "Danse Club",
            },
          ],
        },
      }),
    );

    const { getByText } = await render(<CareerScreen {...props} />);

    expect(getByText("Licence FFD-2")).toBeTruthy();
    expect(
      getByText("Léa Martin (Danse Club) souhaite former un couple avec vous"),
    ).toBeTruthy();
  });

  it("ignores the answer to an older search text", async () => {
    useCareerLogic.mockReturnValue(makeCareerState());
    const member = (firstName: string) => ({
      id: firstName,
      firstName,
      lastName: "Test",
      clubName: null,
    });
    let answerOld: (found: CareerSearchMember[]) => void = () => {};
    const search = jest
      .spyOn(BackendService, "searchCareerMembers")
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answerOld = resolve;
          }),
      )
      .mockResolvedValueOnce([member("Alice")]);
    const { getByTestId, findByText, getByText, queryByText } = await render(
      <CareerScreen {...createMockScreenProps()} />,
    );
    await fireEvent.changeText(getByTestId("career-search"), "al");
    await waitFor(() =>
      expect(search).toHaveBeenLastCalledWith("mock-token", "al"),
    );
    await fireEvent.changeText(getByTestId("career-search"), "alice");
    await findByText("Alice Test");

    await act(async () => {
      answerOld([member("Alba")]);
    });
    expect(getByText("Alice Test")).toBeTruthy();
    expect(queryByText("Alba Test")).toBeNull();
  });

  it("ouvre la recherche dans les règlements", async () => {
    const parentNavigate = jest.fn();
    (props.navigation.getParent as unknown as jest.Mock).mockReturnValue({
      navigate: parentNavigate,
    });
    useCareerLogic.mockReturnValue(makeCareerState());
    const { getByTestId } = await render(<CareerScreen {...props} />);
    await fireEvent.press(getByTestId("career-regulations"));
    expect(parentNavigate).toHaveBeenCalledWith("Regulations");
  });

  it("recharge les demandes de couple après un échec", async () => {
    useCareerLogic.mockReturnValue(makeCareerState());
    const refetch = jest.fn().mockRejectedValue(new Error("offline"));
    usePartnerRequests.mockReturnValue(
      makePartnerRequestsState({ isError: true, refetch }),
    );
    const { getByTestId } = await render(<CareerScreen {...props} />);
    await fireEvent.press(getByTestId("partner-requests-retry"));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("recharge aussi les demandes de couple au pull-to-refresh", async () => {
    const refresh = jest.fn().mockResolvedValue(undefined);
    const state = makePartnerRequestsState();
    usePartnerRequests.mockReturnValue(state);
    useCareerLogic.mockReturnValue(makeCareerState({ refresh }));

    const { getByTestId } = await render(<CareerScreen {...props} />);
    await act(async () => {
      getByTestId("career-scroll").props.refreshControl.props.onRefresh();
    });

    expect(refresh).toHaveBeenCalled();
    expect(state.refetch).toHaveBeenCalled();
  });
});

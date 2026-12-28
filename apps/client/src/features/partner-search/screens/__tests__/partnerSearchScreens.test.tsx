import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import React from "react";
import {
  Alert,
  type AlertButton,
  DeviceEventEmitter,
  Dimensions,
} from "react-native";
import { KEYBOARD_TOOLBAR_SPACE } from "../../../../components/keyboardSpace";
import {
  PartnerSearchApi,
  type PartnerSearchCardDto,
  type PartnerSearchMeDto,
} from "../../../../services/api/partner-search-api";
import { PartnerSearchEntry } from "../../components/PartnerSearchEntry";
import { MyPartnerProfileScreen } from "../MyPartnerProfileScreen";
import { PartnerConversationScreen } from "../PartnerConversationScreen";
import { PartnerMatchesScreen } from "../PartnerMatchesScreen";
import { PartnerProfileScreen } from "../PartnerProfileScreen";
import { PartnerSearchScreen } from "../PartnerSearchScreen";

jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useFocusEffect: (effect: () => void) =>
    jest.requireActual<typeof React>("react").useEffect(effect, [effect]),
  useIsFocused: () => true,
}));
jest.mock("../../../../context/ThemeContext", () => ({
  useTheme: () =>
    (
      require("../../../../__tests__/mocks/mockTheme") as typeof import("../../../../__tests__/mocks/mockTheme")
    ).mockUseTheme(),
}));
jest.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("../../../../services/api/partner-search-api", () => ({
  PartnerSearchApi: {
    getMine: jest.fn(),
    save: jest.fn(),
    remove: jest.fn(),
    getCandidates: jest.fn(),
    getPhoto: jest.fn(),
    choose: jest.fn(),
    getMatches: jest.fn(),
    getMessages: jest.fn(),
    markRead: jest.fn(),
    send: jest.fn(),
    getBlocks: jest.fn(),
    block: jest.fn(),
    report: jest.fn(),
    leave: jest.fn(),
  },
}));

const api = jest.mocked(PartnerSearchApi);
const navigation = {
  navigate: jest.fn(),
  replace: jest.fn(),
  goBack: jest.fn(),
  popTo: jest.fn(),
};
let client: QueryClient;
const show = (
  Screen: React.ComponentType<never>,
  params: Record<string, unknown> = {},
) => {
  const Shown = Screen as React.ComponentType<Record<string, unknown>>;
  return render(
    <QueryClientProvider client={client}>
      <Shown navigation={navigation} route={{ params }} />
    </QueryClientProvider>,
  );
};

const camille: PartnerSearchCardDto = {
  profileId: "p1",
  displayName: "Camille M.",
  levels: [{ style: "LATIN", competitionLevel: "Avancé", passportLevel: null }],
  danceRole: "FOLLOWER",
  seekingRole: "LEADER",
  goal: "COMPETITION",
  heightCm: 168,
  minHeightCm: 175,
  maxHeightCm: null,
  region: "Occitanie",
  about: "Je danse depuis dix ans.",
  photoIds: [],
};
const mine = (patch: Partial<PartnerSearchMeDto> = {}) =>
  ({
    refusal: null,
    profile: {
      visible: true,
      styles: ["LATIN"],
      danceRole: "LEADER",
      seekingRole: "FOLLOWER",
      goal: "COMPETITION",
      heightCm: 182,
      minHeightCm: null,
      maxHeightCm: null,
      region: "Occitanie",
      about: null,
      photos: [],
    },
    ...patch,
  }) as PartnerSearchMeDto;
const conversation = (closed = false) => ({
  items: [
    {
      id: "x1",
      mine: true,
      read: true,
      body: "Bonjour !",
      createdAt: new Date().toISOString(),
    },
  ],
  hasMore: false,
  match: {
    id: "m1",
    displayName: "Camille M.",
    closed,
    unread: false,
    profile: closed ? null : camille,
    lastMessage: null,
    lastActivityAt: new Date().toISOString(),
  },
});

let alert: jest.SpyInstance;
/** Presses the button of the confirmation on screen. */
const confirm = (text: string) =>
  act(async () => {
    const buttons = alert.mock.lastCall?.[2] as AlertButton[];
    await buttons.find((button) => button.text === text)?.onPress?.();
  });

beforeEach(() => {
  jest.clearAllMocks();
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  api.getMine.mockResolvedValue(mine());
  api.getCandidates.mockResolvedValue([camille]);
  api.getMatches.mockResolvedValue([]);
  api.getBlocks.mockResolvedValue([]);
  api.getMessages.mockResolvedValue(conversation());
});
afterEach(() => {
  alert.mockRestore();
  client.clear();
});

describe("PartnerSearchEntry (#8)", () => {
  const showEntry = async (me: PartnerSearchMeDto) => {
    api.getMine.mockResolvedValue(me);
    const onPress = jest.fn();
    await render(
      <QueryClientProvider client={client}>
        <PartnerSearchEntry onPress={onPress} />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(api.getMine).toHaveBeenCalled());
    await act(() => Promise.resolve());
    return onPress;
  };

  it.each(["MINOR", "NOT_LICENSEE"] as const)(
    "is never shown to an account refused as %s",
    async (refusal) => {
      await showEntry(mine({ refusal, profile: null }));
      expect(screen.queryByTestId("partner-search-entry")).toBeNull();
    },
  );

  it("opens the search for an adult licensee", async () => {
    const onPress = await showEntry(mine({ profile: null }));
    await fireEvent.press(await screen.findByTestId("partner-search-entry"));
    expect(onPress).toHaveBeenCalled();
  });
});

describe("PartnerSearchScreen (#8)", () => {
  it.each([
    ["partner-search-refused", mine({ refusal: "MINOR", profile: null })],
    ["partner-search-intro", mine({ profile: null })],
    [
      "partner-search-hidden",
      mine({ profile: { ...mine().profile!, visible: false } }),
    ],
  ])("asks for no profile while it shows %s", async (testID, me) => {
    api.getMine.mockResolvedValue(me);
    await show(PartnerSearchScreen);
    expect(await screen.findByTestId(testID)).toBeTruthy();
    expect(api.getCandidates).not.toHaveBeenCalled();
  });

  it("opens the match when the choice is mutual", async () => {
    api.choose.mockResolvedValue({ matchId: "m1" });
    await show(PartnerSearchScreen);
    expect(await screen.findByText("Camille M.")).toBeTruthy();
    expect(screen.getByText("1,68 m")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("partner-like"));
    await waitFor(() =>
      expect(navigation.navigate).toHaveBeenCalledWith("PartnerMatch", {
        matchId: "m1",
        card: camille,
      }),
    );
    expect(api.choose).toHaveBeenCalledWith("p1", true);
  });

  it("says when nobody is left", async () => {
    api.getCandidates.mockResolvedValue([]);
    await show(PartnerSearchScreen);
    expect(await screen.findByTestId("partner-search-empty")).toBeTruthy();
  });

  it("offers a retry after a failed load", async () => {
    api.getMine.mockRejectedValueOnce(new Error("Pas de réseau"));
    await show(PartnerSearchScreen);
    expect(await screen.findByText("Pas de réseau")).toBeTruthy();
    await fireEvent.press(screen.getByText("Réessayer"));
    expect(await screen.findByText("Camille M.")).toBeTruthy();
  });
});

describe("PartnerProfileScreen (#8)", () => {
  it("reports with a reason, and says it is sent", async () => {
    api.report.mockResolvedValue(undefined);
    await show(PartnerProfileScreen, { card: camille });
    expect(screen.getByText("Un cavalier, à partir de 1,75 m")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("partner-report"));
    await fireEvent.press(screen.getByText("Faux profil"));
    await fireEvent.press(screen.getByText("Envoyer"));
    expect(await screen.findByTestId("partner-reported")).toBeTruthy();
    expect(api.report).toHaveBeenCalledWith({
      profileId: "p1",
      reason: "FALSE_PROFILE",
    });
  });

  it("blocks after a confirmation, then leaves the profile", async () => {
    api.block.mockResolvedValue(undefined);
    await show(PartnerProfileScreen, { card: camille });
    await fireEvent.press(screen.getByTestId("partner-block"));
    expect(api.block).not.toHaveBeenCalled();
    await confirm("Bloquer");
    expect(api.block).toHaveBeenCalledWith({ profileId: "p1" });
    await waitFor(() =>
      expect(navigation.popTo).toHaveBeenCalledWith("PartnerSearch"),
    );
  });

  it("offers no choice once the two are matched", async () => {
    await show(PartnerProfileScreen, { card: camille, matchId: "m1" });
    expect(screen.queryByTestId("partner-like")).toBeNull();
    expect(screen.getByTestId("partner-leave")).toBeTruthy();
  });
});

describe("PartnerMatchesScreen (#8)", () => {
  it("opens a conversation", async () => {
    api.getMatches.mockResolvedValue([conversation().match] as never);
    await show(PartnerMatchesScreen);
    expect(await screen.findByText("Dites bonjour !")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("partner-match-m1"));
    expect(navigation.navigate).toHaveBeenCalledWith("PartnerConversation", {
      matchId: "m1",
    });
  });
});

describe("PartnerConversationScreen (#8)", () => {
  const write = async (text: string) => {
    await fireEvent.changeText(
      await screen.findByTestId("partner-message-input"),
      text,
    );
    await fireEvent.press(screen.getByTestId("partner-send"));
  };

  it("sends a message, and keeps the text of a refused one", async () => {
    api.send.mockRejectedValueOnce(new Error("Ce message n'est pas accepté."));
    await show(PartnerConversationScreen, { matchId: "m1" });
    await write("  Salut  ");
    expect(await screen.findByTestId("partner-send-error")).toBeTruthy();
    const input = () => screen.getByTestId("partner-message-input").props.value;
    expect(input()).toBe("  Salut  ");

    api.send.mockResolvedValue({
      ...conversation().items[0],
      id: "x2",
      body: "Salut",
    });
    await fireEvent.press(screen.getByTestId("partner-send"));
    await waitFor(() => expect(input()).toBe(""));
    expect(api.send).toHaveBeenLastCalledWith("m1", "Salut");
  });

  it("keeps the message field above the keyboard toolbar (#1490)", async () => {
    api.getMessages.mockResolvedValue(conversation());
    await show(PartnerConversationScreen, { matchId: "m1" });
    const view = await screen.findByTestId("partner-conversation-keyboard");
    const { height } = Dimensions.get("window");
    await fireEvent(view, "layout", {
      persist: () => undefined,
      nativeEvent: { layout: { x: 0, y: 0, width: 390, height } },
    });
    await act(() => {
      DeviceEventEmitter.emit("keyboardWillShow", {
        duration: 0,
        endCoordinates: { screenY: height - 300, height: 300 },
      });
    });
    await waitFor(() =>
      expect(screen.getByTestId("partner-conversation-keyboard")).toHaveStyle({
        paddingBottom: 300 + KEYBOARD_TOOLBAR_SPACE,
      }),
    );
  });

  it("offers no reply once it is over", async () => {
    api.getMessages.mockResolvedValue(conversation(true));
    await show(PartnerConversationScreen, { matchId: "m1" });
    expect(
      await screen.findByText(/Cette discussion est terminée/),
    ).toBeTruthy();
    expect(screen.queryByTestId("partner-message-input")).toBeNull();
    expect(screen.queryByTestId("partner-block")).toBeNull();
  });
});

describe("MyPartnerProfileScreen (#8)", () => {
  it("says what is missing, and sends nothing", async () => {
    api.getMine.mockResolvedValue(mine({ profile: null }));
    await show(MyPartnerProfileScreen);
    await fireEvent.press(await screen.findByTestId("partner-form-save"));
    expect(screen.getByTestId("partner-form-message")).toBeTruthy();
    expect(api.save).not.toHaveBeenCalled();
  });

  it("saves my answers", async () => {
    api.save.mockResolvedValue(undefined);
    await show(MyPartnerProfileScreen);
    await fireEvent.changeText(
      await screen.findByTestId("partner-form-height"),
      "1,80",
    );
    await fireEvent.press(screen.getByTestId("partner-form-save"));
    expect(await screen.findByText("Profil enregistré.")).toBeTruthy();
    expect(api.save.mock.lastCall?.[0]).toMatchObject({
      heightCm: 180,
      visible: true,
    });
  });

  it("confirms the first save at the top, next to the photos (#1490)", async () => {
    api.getMine.mockResolvedValue(mine({ profile: null }));
    api.save.mockResolvedValue(undefined);
    await show(MyPartnerProfileScreen);
    await fireEvent.changeText(
      await screen.findByTestId("partner-form-height"),
      "1,80",
    );
    for (const choice of [
      "style-LATIN",
      "role-LEADER",
      "seeking-FOLLOWER",
      "goal-COMPETITION",
      "region-Corse",
    ]) {
      await fireEvent.press(screen.getByTestId(`partner-form-${choice}`));
    }
    api.getMine.mockResolvedValue(mine());
    await fireEvent.press(screen.getByTestId("partner-form-save"));
    expect(await screen.findByTestId("partner-me-created")).toBeTruthy();
    expect(screen.getByText("Mes photos")).toBeTruthy();
    expect(screen.queryByTestId("partner-form-message")).toBeNull();
  });
});

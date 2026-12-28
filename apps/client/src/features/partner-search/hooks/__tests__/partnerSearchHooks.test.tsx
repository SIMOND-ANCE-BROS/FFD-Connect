import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import React from "react";
import {
  PartnerSearchApi,
  type PartnerSearchCardDto,
  type PartnerSearchMatchDto,
  type PartnerSearchMessageDto,
} from "../../../../services/api/partner-search-api";
import { refreshOpenConversation } from "../../utils/openConversation";
import { usePartnerChoice } from "../usePartnerChoice";
import {
  LIVE_REFRESH_MS,
  LIVE_WINDOW_MS,
  usePartnerConversation,
} from "../usePartnerConversation";
import { partnerSearchKeys, usePartnerCandidates } from "../usePartnerSearch";

jest.mock("@react-navigation/native", () => ({
  useFocusEffect: (effect: () => void) =>
    jest.requireActual<typeof React>("react").useEffect(effect, [effect]),
  useIsFocused: () => true,
}));
jest.mock("../../../../hooks/useAppIsActive", () => ({
  useAppIsActive: () => true,
}));
jest.mock("../../../../services/api/partner-search-api", () => ({
  PartnerSearchApi: {
    getCandidates: jest.fn(),
    choose: jest.fn(),
    getMessages: jest.fn(),
    markRead: jest.fn(),
    send: jest.fn(),
  },
}));

const api = jest.mocked(PartnerSearchApi);
const card = (profileId: string) => ({ profileId }) as PartnerSearchCardDto;

let client: QueryClient;
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

beforeEach(() => {
  jest.clearAllMocks();
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
});
afterEach(() => client.clear());

describe("choices (#8)", () => {
  const setup = async (onDone = jest.fn()) => {
    api.getCandidates.mockResolvedValueOnce([card("a"), card("b")]);
    const { result } = await renderHook(
      () => ({
        candidates: usePartnerCandidates({}, true),
        choice: usePartnerChoice(onDone),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.candidates.data).toHaveLength(2));
    const ids = () =>
      result.current.candidates.data?.map(({ profileId }) => profileId);
    return { result, onDone, ids };
  };

  it("shows the next profile at once and reports the match", async () => {
    const { result, onDone, ids } = await setup();
    let answer: (value: { matchId: string }) => void = () => {};
    api.choose.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    await act(() => result.current.choice.decide(card("a"), true));
    await waitFor(() => expect(ids()).toEqual(["b"]));
    expect(onDone).not.toHaveBeenCalled();
    await act(() => answer({ matchId: "m1" }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(card("a"), "m1"));
  });

  it("brings the profile back when the choice fails", async () => {
    const { result, onDone, ids } = await setup();
    api.choose.mockRejectedValue(new Error("Pas de réseau"));
    await act(() => result.current.choice.decide(card("a"), true));
    await waitFor(() =>
      expect(result.current.choice.error).toBe("Pas de réseau"),
    );
    expect(ids()).toEqual(["a", "b"]);
    expect(onDone).not.toHaveBeenCalled();
  });

  it("asks for more once the last profile is decided", async () => {
    const { result, ids } = await setup();
    api.choose.mockResolvedValue({ matchId: null });
    api.getCandidates.mockResolvedValueOnce([card("c")]);
    await act(() => result.current.choice.decide(card("a"), false));
    expect(api.getCandidates).toHaveBeenCalledTimes(1);
    await act(() => result.current.choice.decide(card("b"), false));
    await waitFor(() => expect(ids()).toEqual(["c"]));
  });
});

describe("conversation (#8)", () => {
  const message = (
    id: string,
    patch: Partial<PartnerSearchMessageDto> = {},
  ): PartnerSearchMessageDto => ({
    id,
    mine: false,
    read: false,
    body: id,
    createdAt: new Date().toISOString(),
    ...patch,
  });
  const match = { id: "m1", closed: false } as PartnerSearchMatchDto;
  const page = (items: PartnerSearchMessageDto[], closed = false) => ({
    items,
    hasMore: false,
    match: { ...match, closed },
  });
  const setup = async () => {
    const { result, unmount } = await renderHook(
      () => usePartnerConversation("m1"),
      { wrapper },
    );
    await waitFor(() => expect(result.current.match).toBeDefined());
    const ids = () => result.current.messages.map(({ id }) => id);
    return { result, unmount, ids };
  };

  it("marks the messages read, and clears the badge of the list", async () => {
    client.setQueryData(partnerSearchKeys.matches, [
      { ...match, unread: true },
    ]);
    api.getMessages.mockResolvedValue(page([message("x1")]));
    api.markRead.mockResolvedValue(undefined);
    const { unmount } = await setup();
    await waitFor(() =>
      expect(client.getQueryData(partnerSearchKeys.matches)).toEqual([
        { ...match, unread: false },
      ]),
    );
    expect(api.markRead).toHaveBeenCalledTimes(1);
    await unmount();
  });

  it("does not mark my own messages", async () => {
    api.getMessages.mockResolvedValue(page([message("x1", { mine: true })]));
    const { unmount } = await setup();
    expect(api.markRead).not.toHaveBeenCalled();
    await unmount();
  });

  it("adds what I send, and reads again on a push", async () => {
    const mine = message("x2", { mine: true });
    api.getMessages.mockResolvedValue(page([message("x1", { read: true })]));
    api.send.mockResolvedValue(mine);
    const { result, ids, unmount } = await setup();
    await act(() => result.current.send.mutateAsync("Bonjour"));
    await waitFor(() => expect(ids()).toEqual(["x2", "x1"]));

    api.getMessages.mockResolvedValue(
      page([message("x3", { read: true }), mine]),
    );
    await act(() => {
      refreshOpenConversation({ type: "PARTNER_SEARCH", matchId: "m1" });
    });
    await waitFor(() => expect(ids()).toEqual(["x3", "x2"]));
    await unmount();
  });

  describe("reads again by itself", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());
    const reads = async (ms: number) => {
      api.getMessages.mockClear();
      await act(() => jest.advanceTimersByTimeAsync(ms));
      return api.getMessages.mock.calls.length;
    };

    it("while people are writing, then lets the server sleep", async () => {
      api.getMessages.mockResolvedValue(page([message("x1", { read: true })]));
      const { unmount } = await setup();
      expect(await reads(LIVE_REFRESH_MS + 100)).toBe(1);
      await reads(LIVE_WINDOW_MS);
      expect(await reads(LIVE_WINDOW_MS)).toBe(0);
      await unmount();
    });

    it("never once the conversation is over", async () => {
      api.getMessages.mockResolvedValue(page([], true));
      const { unmount } = await setup();
      expect(await reads(LIVE_WINDOW_MS)).toBe(0);
      await unmount();
    });
  });
});

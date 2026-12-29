import { useIsFocused } from "@react-navigation/native";
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useAppIsActive } from "../../../hooks/useAppIsActive";
import {
  PartnerSearchApi,
  type PartnerSearchMatchDto,
  type PartnerSearchMessagesDto,
} from "../../../services/api/partner-search-api";
import { registerOpenConversation } from "../utils/openConversation";
import { partnerSearchKeys } from "./usePartnerSearch";

/**
 * While two people are writing, the conversation is read again this often, and
 * only this long after the last message seen here. A push refreshes it too,
 * but the server sends one until the messages are read, and notifications may
 * be off. Past that delay nothing keeps the scale-to-zero backend awake.
 */
export const LIVE_REFRESH_MS = 20_000;
export const LIVE_WINDOW_MS = 5 * 60_000;

type Pages = InfiniteData<PartnerSearchMessagesDto, string | undefined>;

export function usePartnerConversation(matchId: string) {
  const queryClient = useQueryClient();
  const queryKey = useMemo(
    () => partnerSearchKeys.messages(matchId),
    [matchId],
  );
  const focused = useIsFocused();
  const active = useAppIsActive();
  const onScreen = focused && active;
  const [openedAt] = useState(() => Date.now());

  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) =>
      PartnerSearchApi.getMessages(matchId, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) =>
      page.hasMore ? page.items.at(-1)?.id : undefined,
    refetchOnWindowFocus: false,
    retry: false,
    refetchInterval: ({ state }) => {
      const first = state.data?.pages[0];
      if (!onScreen || !first || first.match.closed) return false;
      const last = first.items[0]?.createdAt;
      const since = Math.max(openedAt, last ? Date.parse(last) : 0);
      return Date.now() - since < LIVE_WINDOW_MS ? LIVE_REFRESH_MS : false;
    },
  });
  const { refetch } = query;

  // Coming back to the conversation, from another screen or another app.
  useEffect(() => {
    if (!onScreen) return undefined;
    if (queryClient.getQueryData(queryKey)) void refetch();
    return registerOpenConversation(matchId, () => void refetch());
  }, [onScreen, matchId, queryClient, queryKey, refetch]);

  const messages = useMemo(
    () => query.data?.pages.flatMap((page) => page.items) ?? [],
    [query.data],
  );
  const unreadId = messages.find((m) => !m.mine && !m.read)?.id;

  useEffect(() => {
    if (!onScreen || !unreadId) return;
    PartnerSearchApi.markRead(matchId)
      .then(() =>
        queryClient.setQueryData<PartnerSearchMatchDto[]>(
          partnerSearchKeys.matches,
          (matches) =>
            matches?.map((m) =>
              m.id === matchId ? { ...m, unread: false } : m,
            ),
        ),
      )
      // Still unread on the server: marked the next time it is opened.
      .catch(() => {});
  }, [onScreen, unreadId, matchId, queryClient]);

  const send = useMutation({
    mutationFn: (body: string) => PartnerSearchApi.send(matchId, body),
    onSuccess: async (message) => {
      // A read under way does not know this message: it must not land after.
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<Pages>(queryKey, (data) => {
        if (!data) return data;
        const [first, ...rest] = data.pages;
        return {
          ...data,
          pages: [{ ...first, items: [message, ...first.items] }, ...rest],
        };
      });
      void queryClient.invalidateQueries({
        queryKey: partnerSearchKeys.matches,
      });
    },
    // Closed meanwhile: the conversation shows it.
    onError: () => void refetch(),
  });

  return { query, messages, match: query.data?.pages[0]?.match, send };
}

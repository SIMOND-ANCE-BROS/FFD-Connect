import { useFocusEffect } from "@react-navigation/native";
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { useCallback } from "react";
import {
  PartnerSearchApi,
  type PartnerSearchCardDto,
  type PartnerSearchFilters,
  type PartnerSearchMatchDto,
  type PartnerSearchMeDto,
  type PartnerSearchTargetDto,
  type ReportPartnerDto,
} from "../../../services/api/partner-search-api";

/**
 * Partner search (#8). Every key starts with this root, which is kept out of
 * the copy persisted on the phone (queryClient.tsx).
 */
const ROOT = "partner-search";
export const partnerSearchKeys = {
  all: [ROOT] as const,
  me: [ROOT, "me"] as const,
  candidates: (filters: PartnerSearchFilters) =>
    [ROOT, "candidates", filters] as const,
  allCandidates: [ROOT, "candidates"] as const,
  matches: [ROOT, "matches"] as const,
  messages: (matchId: string) => [ROOT, "messages", matchId] as const,
  photo: (id: string) => [ROOT, "photo", id] as const,
  blocks: [ROOT, "blocks"] as const,
};

/** Data read less than this long ago is not read again on focus. */
export const PARTNER_SEARCH_FRESH_MS = 30_000;

/** No polling nor retry: every request wakes the scale-to-zero backend. */
const QUIET = { refetchOnWindowFocus: false, retry: false } as const;

/** Reads the query again when the screen comes back, if it has aged. */
function useRefetchOnFocus(
  queryKey: QueryKey,
  { onlyEmpty = false, freshMs = PARTNER_SEARCH_FRESH_MS } = {},
) {
  const queryClient = useQueryClient();
  const hash = JSON.stringify(queryKey);
  useFocusEffect(
    useCallback(() => {
      const key = JSON.parse(hash) as QueryKey;
      const state = queryClient.getQueryState(key);
      if (
        !state?.data ||
        (onlyEmpty && (state.data as unknown[]).length > 0) ||
        Date.now() - state.dataUpdatedAt < freshMs
      ) {
        return;
      }
      void queryClient.refetchQueries({ queryKey: key, exact: true });
    }, [queryClient, hash, onlyEmpty, freshMs]),
  );
}

export interface PartnerChoice {
  card: PartnerSearchCardDto;
  liked: boolean;
}

/** Whether I may use the search, and my profile. */
export function useMyPartnerProfile() {
  useRefetchOnFocus(partnerSearchKeys.me);
  return useQuery<PartnerSearchMeDto>({
    queryKey: partnerSearchKeys.me,
    queryFn: () => PartnerSearchApi.getMine(),
    ...QUIET,
  });
}

/** Changes of my own profile; the profile is read again after each. */
export function useMyPartnerProfileActions() {
  const queryClient = useQueryClient();
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: partnerSearchKeys.me });
  // My styles, height and region decide who I am shown.
  const refreshAll = async () => {
    queryClient.removeQueries({ queryKey: partnerSearchKeys.allCandidates });
    await refresh();
  };
  return {
    save: useMutation({
      mutationFn: PartnerSearchApi.save,
      onSuccess: refreshAll,
    }),
    remove: useMutation({
      mutationFn: PartnerSearchApi.remove,
      onSuccess: async () => {
        queryClient.removeQueries({ queryKey: partnerSearchKeys.matches });
        await refreshAll();
      },
    }),
    addPhoto: useMutation({
      mutationFn: PartnerSearchApi.addPhoto,
      onSettled: refresh,
    }),
    removePhoto: useMutation({
      mutationFn: PartnerSearchApi.removePhoto,
      onSettled: refresh,
    }),
  };
}

/** Profiles to decide on, in the order of the server. */
export function usePartnerCandidates(
  filters: PartnerSearchFilters,
  enabled: boolean,
) {
  const queryKey = partnerSearchKeys.candidates(filters);
  // Only when nobody was left: the profile on screen must not change by itself.
  useRefetchOnFocus(queryKey, { onlyEmpty: true });
  return useQuery({
    queryKey,
    queryFn: () => PartnerSearchApi.getCandidates(filters),
    enabled,
    ...QUIET,
  });
}

/** « Passer » or « Danser ensemble » on a profile. */
export function useChoosePartner() {
  const queryClient = useQueryClient();
  const queryKey = partnerSearchKeys.allCandidates;
  return useMutation({
    mutationFn: ({ card, liked }: PartnerChoice) =>
      PartnerSearchApi.choose(card.profileId, liked),
    // The next card shows at once; a failed choice brings the card back.
    onMutate: ({ card }) => {
      const shownIn = queryClient
        .getQueriesData<PartnerSearchCardDto[]>({ queryKey })
        .filter(([, cards]) =>
          cards?.some(({ profileId }) => profileId === card.profileId),
        )
        .map(([key]) => key);
      removeCandidate(queryClient, card.profileId);
      return { shownIn };
    },
    onError: (_error, { card }, context) => {
      for (const key of context?.shownIn ?? []) {
        queryClient.setQueryData<PartnerSearchCardDto[]>(key, (cards = []) => [
          card,
          ...cards,
        ]);
      }
    },
    onSuccess: ({ matchId }) => {
      if (matchId) {
        void queryClient.invalidateQueries({
          queryKey: partnerSearchKeys.matches,
        });
      }
      // Last card decided: the server may have more than one page of profiles.
      void queryClient.invalidateQueries({
        queryKey,
        predicate: ({ state }) =>
          Array.isArray(state.data) && state.data.length === 0,
      });
    },
  });
}

function removeCandidate(
  queryClient: ReturnType<typeof useQueryClient>,
  profileId: string,
) {
  queryClient.setQueriesData<PartnerSearchCardDto[]>(
    { queryKey: partnerSearchKeys.allCandidates },
    (cards) => cards?.filter((card) => card.profileId !== profileId),
  );
}

/**
 * My conversations, latest activity first. The list itself passes a short
 * `freshMs`: opening it is asking for what is new.
 */
export function usePartnerMatches({
  enabled = true,
  freshMs = PARTNER_SEARCH_FRESH_MS,
} = {}) {
  useRefetchOnFocus(partnerSearchKeys.matches, { freshMs });
  return useQuery<PartnerSearchMatchDto[]>({
    queryKey: partnerSearchKeys.matches,
    queryFn: () => PartnerSearchApi.getMatches(),
    enabled,
    ...QUIET,
  });
}

/** Address of a photo, kept in memory for as long as it is shown. */
export function usePartnerPhoto(id: string | undefined) {
  return useQuery({
    queryKey: partnerSearchKeys.photo(id ?? ""),
    queryFn: () => PartnerSearchApi.getPhoto(id ?? ""),
    enabled: id !== undefined,
    staleTime: Infinity,
    ...QUIET,
  });
}

export function usePartnerBlocks(enabled: boolean) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: partnerSearchKeys.blocks,
    queryFn: () => PartnerSearchApi.getBlocks(),
    enabled,
    ...QUIET,
  });
  const unblock = useMutation({
    mutationFn: PartnerSearchApi.unblock,
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: partnerSearchKeys.blocks }),
  });
  return { query, unblock };
}

/** Block, report, leave: open to both a profile and a conversation. */
export function usePartnerSafety() {
  const queryClient = useQueryClient();
  const gone = async (profileId?: string) => {
    if (profileId) removeCandidate(queryClient, profileId);
    await Promise.all(
      [partnerSearchKeys.matches, partnerSearchKeys.blocks].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
  };
  return {
    block: useMutation({
      mutationFn: (target: PartnerSearchTargetDto) =>
        PartnerSearchApi.block(target),
      onSuccess: (_data, target) => gone(target.profileId),
    }),
    report: useMutation({
      mutationFn: (report: ReportPartnerDto) => PartnerSearchApi.report(report),
    }),
    leave: useMutation({
      mutationFn: (matchId: string) => PartnerSearchApi.leave(matchId),
      onSuccess: () => gone(),
    }),
  };
}

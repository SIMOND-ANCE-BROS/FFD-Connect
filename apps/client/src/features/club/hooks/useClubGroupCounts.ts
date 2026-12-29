import { useFocusEffect } from "@react-navigation/native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef } from "react";
import { queryKeys } from "../../../services/queryKeys";
import { ClubService } from "../services/ClubService";

/** Reloads `queryKey` when the screen comes back into focus, not on the first one. */
function useReloadOnRefocus(queryKey: readonly unknown[], enabled: boolean) {
  const queryClient = useQueryClient();
  const hasFocused = useRef(false);
  const key = JSON.stringify(queryKey);
  useFocusEffect(
    useCallback(() => {
      if (!hasFocused.current) {
        hasFocused.current = true;
        return;
      }
      if (!enabled) return;
      queryClient
        .invalidateQueries({ queryKey: JSON.parse(key) as unknown[] })
        .catch(() => {});
    }, [queryClient, key, enabled]),
  );
}

const ACTIVE_COUPLES_KEY = queryKeys.club.partnerships(true);
const SOLO_TEAMS_KEY = queryKeys.club.soloTeams.all;

/**
 * Number of active couples of the club, read through the same cache entry as
 * its own screen. That list also holds the couples the partner club refused or
 * has not answered yet: they are not couples of the club, so not counted.
 * `undefined` while unknown (loading or failure), never a made-up 0.
 */
export function useClubActiveCouplesCount(enabled: boolean) {
  useReloadOnRefocus(ACTIVE_COUPLES_KEY, enabled);
  return useQuery({
    queryKey: ACTIVE_COUPLES_KEY,
    queryFn: () => ClubService.getPartnerships(true),
    select: (data) =>
      data.partnerships.filter((p) => p.status === "ACTIVE").length,
    enabled,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

/** Number of solo teams of the club, from the list its own screen shows. */
export function useClubSoloTeamsCount(enabled: boolean) {
  useReloadOnRefocus(SOLO_TEAMS_KEY, enabled);
  return useQuery({
    queryKey: SOLO_TEAMS_KEY,
    queryFn: () => ClubService.getSoloTeams(),
    select: (teams) => teams.length,
    enabled,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

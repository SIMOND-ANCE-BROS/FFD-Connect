import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  WdsfEventsApi,
  type WdsfPeriod,
} from "../../../services/api/wdsf-events-api";

/** The backend is still reading WDSF: ask again shortly. */
export const WDSF_LOADING_POLL_MS = 3000;
/** The backend keeps its own copy for hours. */
const STALE_TIME_MS = 5 * 60_000;

function useWdsfQuery<T extends { state: string }>(
  key: readonly (string | number)[],
  queryFn: () => Promise<T>,
) {
  const client = useQueryClient();
  const queryKey = ["wdsf", ...key];
  const query = useQuery({
    queryKey,
    // LOADING / UNAVAILABLE never replace data already on screen.
    queryFn: async () => {
      const next = await queryFn();
      const shown = client.getQueryData<T>(queryKey);
      return next.state !== "READY" && shown?.state === "READY" ? shown : next;
    },
    staleTime: ({ state }) =>
      state.data?.state === "READY" ? STALE_TIME_MS : 0,
    // A failed request keeps the former LOADING answer: stop asking then.
    refetchInterval: ({ state }) =>
      state.status !== "error" && state.data?.state === "LOADING"
        ? WDSF_LOADING_POLL_MS
        : false,
  });
  const state = query.data?.state;
  // Offline, the request is paused: neither loading nor an empty list.
  return {
    data: query.data,
    isLoading:
      query.isLoading ||
      (state === "LOADING" && !query.isError && !query.isPaused),
    isUnavailable:
      state === "UNAVAILABLE" ||
      (state !== "READY" && (query.isError || query.isPaused)),
    refetch: query.refetch,
  };
}

export const useWdsfEvents = (period: WdsfPeriod) =>
  useWdsfQuery(["events", period], () => WdsfEventsApi.getEvents(period));

export const useWdsfEvent = (id: string) =>
  useWdsfQuery(["event", id], () => WdsfEventsApi.getEvent(id));

export const useWdsfResults = (competitionId: number) =>
  useWdsfQuery(["results", competitionId], () =>
    WdsfEventsApi.getResults(competitionId),
  );

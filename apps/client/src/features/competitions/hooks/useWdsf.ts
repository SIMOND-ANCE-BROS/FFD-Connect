import { useQuery } from "@tanstack/react-query";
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
  const query = useQuery({
    queryKey: ["wdsf", ...key],
    queryFn,
    // Only good answers are kept: LOADING / UNAVAILABLE are asked again.
    staleTime: ({ state }) =>
      state.data?.state === "READY" ? STALE_TIME_MS : 0,
    refetchInterval: ({ state }) =>
      state.data?.state === "LOADING" ? WDSF_LOADING_POLL_MS : false,
  });
  const state = query.data?.state;
  return {
    data: query.data,
    isLoading: query.isLoading || state === "LOADING",
    isUnavailable:
      state === "UNAVAILABLE" || (query.isError && state !== "READY"),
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

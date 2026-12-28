import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import {
  FederalEventsApi,
  type FederalEventDto,
} from "../../../services/api/federal-events-api";
import { queryKeys } from "../../../services/queryKeys";

/** Shown for an event the calendar gives no type. */
const UNTYPED = "Autre";

export const eventTypeOf = ({ type }: FederalEventDto): string =>
  type ?? UNTYPED;

/**
 * Upcoming events of the federal calendar and the types among them (#1443).
 * The types are the calendar's own: a new one needs no new version of the app.
 */
export const useFederalEvents = () => {
  const query = useQuery({
    queryKey: queryKeys.federalEvents,
    queryFn: () => FederalEventsApi.getUpcoming(),
    staleTime: 5 * 60_000,
  });
  const types = useMemo(
    () =>
      [...new Set((query.data ?? []).map(eventTypeOf))].sort(
        (a, b) =>
          Number(a === UNTYPED) - Number(b === UNTYPED) ||
          a.localeCompare(b, "fr"),
      ),
    [query.data],
  );
  return { ...query, types };
};

// Side-effect: configures the generated OpenAPI client (baseUrl + auth + refresh).
import "../../api/client";
import {
  wdsfEventsControllerGetEvent,
  wdsfEventsControllerGetEvents,
  wdsfEventsControllerGetResults,
  type WdsfCompetitionDto,
  type WdsfEventDetailDto,
  type WdsfEventResponseDto,
  type WdsfEventsResponseDto,
  type WdsfEventSummaryDto,
  type WdsfRankingRowDto,
  type WdsfResultsResponseDto,
} from "../../api/generated";
import { ERROR_MESSAGES } from "../../constants/errorMessages";

export type {
  WdsfCompetitionDto,
  WdsfEventDetailDto,
  WdsfEventResponseDto,
  WdsfEventsResponseDto,
  WdsfEventSummaryDto,
  WdsfRankingRowDto,
  WdsfResultsResponseDto,
};

export type WdsfPeriod = "upcoming" | "past";

/** A body without `state` (older backend) is a failure, not an empty list. */
function unwrap<T extends { state: string }>(result: {
  data?: T;
  error?: unknown;
}): T {
  if (result.error !== undefined || !result.data?.state) {
    throw new Error(ERROR_MESSAGES.LOADING_FAILED);
  }
  return result.data;
}

/** WDSF international calendar and rankings (#1185, #1186). */
export const WdsfEventsApi = {
  async getEvents(period: WdsfPeriod): Promise<WdsfEventsResponseDto> {
    return unwrap(await wdsfEventsControllerGetEvents({ query: { period } }));
  },

  async getEvent(id: string): Promise<WdsfEventResponseDto> {
    return unwrap(await wdsfEventsControllerGetEvent({ path: { id } }));
  },

  async getResults(competitionId: number): Promise<WdsfResultsResponseDto> {
    return unwrap(
      await wdsfEventsControllerGetResults({ path: { id: competitionId } }),
    );
  },
};

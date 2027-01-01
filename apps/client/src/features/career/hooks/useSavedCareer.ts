import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import type {
  CareerRegistration,
  CareerResponse,
  CareerResult,
} from "../../../services/api/career-api";
import {
  queryKeys,
  SAVED_CAREER_MAX_AGE_MS,
} from "../../../services/queryKeys";
import { useAuthStore } from "../../../stores/auth.store";
import { partnerScope } from "./useCurrentPartner";

export interface SavedCareer {
  registrations: CareerRegistration[];
  results: CareerResult[];
}

/**
 * What the phone may keep of a career (#1542, owner's decision): no partner's
 * name, as some are minors. Fields are listed one by one, so that a new field
 * of the API is never kept by accident.
 */
export function withoutPartners(career: CareerResponse): SavedCareer {
  return {
    registrations: career.registrations.map((r) => ({
      id: r.id,
      status: r.status,
      bibNumber: r.bibNumber,
      partnerName: null,
      event: r.event,
      competition: r.competition,
    })),
    results: career.results.map((r) => ({
      id: r.id,
      eventId: r.eventId,
      round: r.round,
      ranking: r.ranking,
      totalParticipants: r.totalParticipants,
      // « Dancer & partner » on the server.
      participantLabel: null,
      event: r.event,
      competition: r.competition,
    })),
  };
}

/**
 * Copy of the dancer's own career in the persisted query cache, purged with it
 * when the session ends, to read it in a gym without network.
 */
export function useSavedCareer() {
  const queryClient = useQueryClient();
  const impersonating = useAuthStore((s) => s.impersonating);
  const impersonatedName = useAuthStore((s) => s.impersonatedName);
  const scope = partnerScope(impersonating, impersonatedName);

  // Never fetches: only follows the copy, restored after the first render.
  const { data, dataUpdatedAt } = useQuery<SavedCareer>({
    queryKey: queryKeys.savedCareer.me(scope),
    queryFn: skipToken,
  });

  const save = useCallback(
    (career: CareerResponse) => {
      queryClient.setQueryData<SavedCareer>(
        queryKeys.savedCareer.me(scope),
        withoutPartners(career),
      );
    },
    [queryClient, scope],
  );

  const isFresh = Date.now() - dataUpdatedAt < SAVED_CAREER_MAX_AGE_MS;
  return {
    saved: data && isFresh ? { ...data, savedAt: dataUpdatedAt } : null,
    save,
  };
}

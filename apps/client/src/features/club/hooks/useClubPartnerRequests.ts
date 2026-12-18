import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { PartnerRequestApi } from "../../../services/api/partner-request-api";
import { useAuthStore } from "../../../stores/auth.store";

/** Root shared by every scope of the club's couple requests (#875). */
export const CLUB_PARTNER_REQUESTS_QUERY_ROOT = [
  "club-partner-requests",
] as const;

/**
 * Scoped to the account the session acts as: a support session must not see
 * the admin's own list under the impersonated club (logout clears the cache).
 */
export function clubPartnerRequestsQueryKey(
  impersonating: boolean,
  impersonatedName: string | null,
) {
  return [
    ...CLUB_PARTNER_REQUESTS_QUERY_ROOT,
    impersonating ? `impersonating:${impersonatedName ?? ""}` : "self",
  ] as const;
}

/**
 * Dancers' couple requests waiting for the club's decision, and the decision
 * itself. A validation creates the couple, so the couples list is refreshed
 * too. No retry: waking a sleeping backend is handled globally.
 */
export function useClubPartnerRequests(enabled = true) {
  const queryClient = useQueryClient();
  const impersonating = useAuthStore((s) => s.impersonating);
  const impersonatedName = useAuthStore((s) => s.impersonatedName);

  const query = useQuery({
    queryKey: clubPartnerRequestsQueryKey(impersonating, impersonatedName),
    queryFn: () => PartnerRequestApi.getClubRequests(),
    enabled,
    refetchOnWindowFocus: false,
    retry: false,
  });

  const invalidate = useCallback(
    () =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: CLUB_PARTNER_REQUESTS_QUERY_ROOT,
        }),
        queryClient.invalidateQueries({ queryKey: ["clubPartnerships"] }),
      ]),
    [queryClient],
  );

  const validate = useMutation({
    mutationFn: ({ id, accepted }: { id: string; accepted: boolean }) =>
      PartnerRequestApi.validate(id, accepted),
    onSettled: invalidate,
  });

  return {
    requests: query.data ?? [],
    /** Loading failed (network, 5xx): the list is empty but not known. */
    isError: query.isError,
    refetch: query.refetch,
    validateRequest: validate.mutateAsync,
    busyId: validate.isPending ? validate.variables.id : null,
  };
}

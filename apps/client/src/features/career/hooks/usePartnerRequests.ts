import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import {
  PartnerRequestApi,
  type MyPartnerRequestsDto,
} from "../../../services/api/partner-request-api";
import { useAuthStore } from "../../../stores/auth.store";

/** Root shared by every scope of the dancer's couple requests (#875). */
export const PARTNER_REQUESTS_QUERY_ROOT = ["partner-requests", "me"] as const;

/**
 * Scoped to the account the session acts as: a support session keeps the
 * session alive, so the admin's own requests must not stand for the
 * impersonated dancer's (logout clears the whole cache).
 */
export function partnerRequestsQueryKey(
  impersonating: boolean,
  impersonatedName: string | null,
) {
  return [
    ...PARTNER_REQUESTS_QUERY_ROOT,
    impersonating ? `impersonating:${impersonatedName ?? ""}` : "self",
  ] as const;
}

const EMPTY: MyPartnerRequestsDto = { sent: [], received: [] };

/**
 * The dancer's couple requests (sent and received) and the actions on them.
 * Each action refreshes the list once it settles (a 409 means it changed
 * meanwhile). No retry: waking a sleeping backend is handled globally.
 */
export function usePartnerRequests() {
  const queryClient = useQueryClient();
  const impersonating = useAuthStore((s) => s.impersonating);
  const impersonatedName = useAuthStore((s) => s.impersonatedName);

  const query = useQuery({
    queryKey: partnerRequestsQueryKey(impersonating, impersonatedName),
    queryFn: () => PartnerRequestApi.getMine(),
    refetchOnWindowFocus: false,
    retry: false,
  });

  const invalidate = useCallback(
    () =>
      queryClient.invalidateQueries({ queryKey: PARTNER_REQUESTS_QUERY_ROOT }),
    [queryClient],
  );

  const create = useMutation({
    mutationFn: (licenseNumber: string) =>
      PartnerRequestApi.create(licenseNumber),
    onSettled: invalidate,
  });
  const respond = useMutation({
    mutationFn: ({ id, accepted }: { id: string; accepted: boolean }) =>
      PartnerRequestApi.respond(id, accepted),
    onSettled: invalidate,
  });
  const cancel = useMutation({
    mutationFn: (id: string) => PartnerRequestApi.cancel(id),
    onSettled: invalidate,
  });

  return {
    requests: query.data ?? EMPTY,
    isLoading: query.isLoading,
    /** Loading failed (network, 5xx): the lists are empty but not known. */
    isError: query.isError,
    refetch: query.refetch,
    createRequest: create.mutateAsync,
    respondToRequest: respond.mutateAsync,
    cancelRequest: cancel.mutateAsync,
    /** Id of the request an action is running on, to disable its buttons. */
    busyId: respond.isPending
      ? respond.variables.id
      : cancel.isPending
        ? cancel.variables
        : null,
  };
}

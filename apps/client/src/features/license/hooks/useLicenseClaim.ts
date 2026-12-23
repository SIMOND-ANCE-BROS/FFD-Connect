import { useFocusEffect } from "@react-navigation/native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import {
  LicenseClaimApi,
  type LicenseClaimDto,
} from "../../../services/api/license-claim-api";
import { useAuthStore } from "../../../stores/auth.store";
import {
  currentSessionGeneration,
  isSameSession,
} from "../../../utils/sessionGeneration";

/** A PENDING state read less than this long ago is not read again on focus. */
export const LICENSE_CLAIM_FRESH_MS = 30_000;

/**
 * Scoped to the account the session acts as, like the renewal status: an
 * impersonation keeps the session alive. Kept out of the persisted cache
 * (queryClient.tsx).
 */
export function licenseClaimQueryKey(
  impersonating: boolean,
  impersonatedName: string | null,
) {
  return [
    "license-claim",
    impersonating ? `impersonating:${impersonatedName ?? ""}` : "self",
  ] as const;
}

/**
 * Where the proof of the account's licence stands (#987). Loaded once per
 * mount, no polling nor refetch on foreground (every request wakes the
 * scale-to-zero backend); read again on focus only while PENDING, the one
 * state somebody else changes.
 */
export function useLicenseClaim() {
  const queryClient = useQueryClient();
  const impersonating = useAuthStore((s) => s.impersonating);
  const impersonatedName = useAuthStore((s) => s.impersonatedName);
  const queryKey = useMemo(
    () => licenseClaimQueryKey(impersonating, impersonatedName),
    [impersonating, impersonatedName],
  );

  const query = useQuery({
    queryKey,
    queryFn: () => LicenseClaimApi.getMine(),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });

  useFocusEffect(
    useCallback(() => {
      const state = queryClient.getQueryState<LicenseClaimDto>(queryKey);
      if (
        state?.data?.status !== "PENDING" ||
        Date.now() - state.dataUpdatedAt < LICENSE_CLAIM_FRESH_MS
      ) {
        return;
      }
      void queryClient.refetchQueries(
        { queryKey, exact: true },
        { cancelRefetch: false },
      );
    }, [queryClient, queryKey]),
  );

  const submit = useMutation({
    // Identity the answer belongs to (#892).
    onMutate: () => ({ sessionGeneration: currentSessionGeneration() }),
    mutationFn: (proof: { licenseNumber: string; photoUri: string }) =>
      LicenseClaimApi.submit(proof.licenseNumber, proof.photoUri),
    onSuccess: (data, _proof, context) => {
      // Never into the next account's cache after a session change.
      if (!isSameSession(context.sessionGeneration)) return;
      queryClient.setQueryData(queryKey, data);
    },
  });

  return {
    claim: query.data,
    isLoading: query.isLoading,
    refetch: query.refetch,
    submit,
  };
}

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ClubDisciplinesApi } from "../../../services/api/club-disciplines-api";
import { useCapabilityStore } from "../../../stores/capability.store";
import { useAuthStore } from "../../../stores/auth.store";

/** The catalog is reference data, cached one hour by the server too. */
const CATALOG_STALE_TIME_MS = 60 * 60 * 1000;

/**
 * Disciplines of the connected club and the catalog to choose from (#1025).
 * Scoped to the account the session acts as: a support session must not read
 * another club's list from the cache.
 */
export function useClubDisciplines() {
  const queryClient = useQueryClient();
  const impersonating = useAuthStore((s) => s.impersonating);
  const impersonatedName = useAuthStore((s) => s.impersonatedName);
  const queryKey = [
    "clubDisciplines",
    impersonating ? `impersonating:${impersonatedName ?? ""}` : "self",
  ];

  const mine = useQuery({
    queryKey,
    queryFn: () => ClubDisciplinesApi.getMine(),
    refetchOnWindowFocus: false,
    retry: false,
  });
  const catalog = useQuery({
    queryKey: ["disciplineCatalog"],
    queryFn: () => ClubDisciplinesApi.getCatalog(),
    staleTime: CATALOG_STALE_TIME_MS,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const save = useMutation({
    mutationFn: (codes: string[]) => ClubDisciplinesApi.setMine(codes),
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKey, updated);
      // The club account's own screens follow at once (#1026).
      void useCapabilityStore.getState().load();
    },
  });

  return {
    disciplines: mine.data?.disciplines ?? null,
    domains: catalog.data ?? [],
    saving: save.isPending,
    save: save.mutateAsync,
  };
}

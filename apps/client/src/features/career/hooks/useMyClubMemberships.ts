import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ClubMembershipApi,
  type ChooseMembershipDto,
} from "../../../services/api/club-membership-api";
import { useAuthStore } from "../../../stores/auth.store";

const ROOT = ["my-club-memberships"] as const;

/**
 * Membership campaigns of the member's club (#647). Scoped to the account the
 * session acts as, like the couple requests.
 */
export function useMyClubMemberships() {
  const queryClient = useQueryClient();
  const scope = useAuthStore((s) =>
    s.impersonating ? `impersonating:${s.impersonatedName ?? ""}` : "self",
  );
  const query = useQuery({
    queryKey: [...ROOT, scope],
    queryFn: () => ClubMembershipApi.getMine(),
    refetchOnWindowFocus: false,
    retry: false,
  });
  const choose = useMutation({
    mutationFn: ({
      season,
      body,
    }: {
      season: number;
      body: ChooseMembershipDto;
    }) => ClubMembershipApi.chooseMine(season, body),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ROOT }),
  });
  return {
    // Unknown (loading, failure) reads as nothing: the section stays hidden,
    // pull-to-refresh tries again.
    campaigns: query.data ?? [],
    refetch: query.refetch,
    choose: choose.mutateAsync,
  };
}

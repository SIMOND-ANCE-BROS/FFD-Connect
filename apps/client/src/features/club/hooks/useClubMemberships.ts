import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  ClubMembershipApi,
  type MembershipFollowUp,
  type RecordMembershipDto,
  type SaveMembershipCampaignDto,
} from "../../../services/api/club-membership-api";
import { useAuthStore } from "../../../stores/auth.store";

const ROOT = "club-memberships";

/**
 * The club's campaign for a season and the follow-up of its members (#647).
 * Scoped to the account the session acts as: a support session keeps the cache
 * alive. No retry: waking a sleeping backend is handled globally.
 */
export function useClubMemberships(
  season: number,
  followUp: MembershipFollowUp | undefined,
) {
  const queryClient = useQueryClient();
  const impersonatedName = useAuthStore((s) =>
    s.impersonating ? `impersonating:${s.impersonatedName ?? ""}` : "self",
  );
  const scope = [ROOT, impersonatedName, season];

  const campaign = useQuery({
    queryKey: [...scope, "campaign"],
    queryFn: () => ClubMembershipApi.getCampaign(season),
    refetchOnWindowFocus: false,
    retry: false,
  });

  const members = useInfiniteQuery({
    queryKey: [...scope, "members", followUp ?? "ALL"],
    queryFn: ({ pageParam }) =>
      ClubMembershipApi.getFollowUp(season, followUp, pageParam),
    initialPageParam: 0,
    getNextPageParam: ({ meta }) =>
      meta.hasMore ? meta.skip + meta.take : undefined,
    refetchOnWindowFocus: false,
    retry: false,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: [ROOT] });

  const save = useMutation({
    mutationFn: (body: SaveMembershipCampaignDto) =>
      ClubMembershipApi.saveCampaign(season, body),
    onSettled: refresh,
  });
  const record = useMutation({
    mutationFn: ({
      userId,
      body,
    }: {
      userId: string;
      body: RecordMembershipDto;
    }) => ClubMembershipApi.recordForMember(season, userId, body),
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: (userId: string) =>
      ClubMembershipApi.removeForMember(season, userId),
    onSettled: refresh,
  });

  const remind = useMutation({
    mutationFn: (id: string) => ClubMembershipApi.remindNotRenewed(season, id),
  });

  return {
    campaign,
    members,
    refresh,
    saveCampaign: save.mutateAsync,
    isSaving: save.isPending,
    recordForMember: record.mutateAsync,
    removeForMember: remove.mutateAsync,
    remindNotRenewed: remind.mutateAsync,
    isReminding: remind.isPending,
  };
}

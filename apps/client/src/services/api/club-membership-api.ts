// Side-effect: configures the generated OpenAPI client (baseUrl + auth + refresh).
import "../../api/client";
import {
  clubMembershipsControllerChooseMine,
  clubMembershipsControllerGetCampaign,
  clubMembershipsControllerGetFollowUp,
  clubMembershipsControllerGetMine,
  clubMembershipsControllerRecordForMember,
  clubMembershipsControllerRemindNotRenewed,
  clubMembershipsControllerRemoveForMember,
  clubMembershipsControllerSaveCampaign,
  type ChooseMembershipDto,
  type ClubAnnouncementDto,
  type MembershipCampaignDto,
  type MembershipDto,
  type MembershipFollowUpPageDto,
  type MembershipFollowUpRowDto,
  type MembershipPlanDto,
  type MyMembershipCampaignDto,
  type RecordMembershipDto,
  type SaveMembershipCampaignDto,
} from "../../api/generated";
import { run, runWithBody } from "./generated-call";

export type {
  ChooseMembershipDto,
  MembershipCampaignDto,
  MembershipDto,
  MembershipFollowUpPageDto,
  MembershipFollowUpRowDto,
  MembershipPlanDto,
  MyMembershipCampaignDto,
  RecordMembershipDto,
  SaveMembershipCampaignDto,
};

/** Follow-up filter of the club's members (#647). */
export type MembershipFollowUp = "PAID" | "PENDING_PAYMENT" | "NOT_RENEWED";

export const MEMBERSHIP_PAGE_SIZE = 30;

/** Season memberships of a club (#647): the club's side and the member's. */
export const ClubMembershipApi = {
  getCampaign: (season: number) =>
    runWithBody<MembershipCampaignDto>(() =>
      clubMembershipsControllerGetCampaign({ path: { season } }),
    ),

  saveCampaign: (season: number, body: SaveMembershipCampaignDto) =>
    runWithBody<MembershipCampaignDto>(() =>
      clubMembershipsControllerSaveCampaign({ path: { season }, body }),
    ),

  getFollowUp: (
    season: number,
    followUp: MembershipFollowUp | undefined,
    skip: number,
  ) =>
    runWithBody<MembershipFollowUpPageDto>(() =>
      clubMembershipsControllerGetFollowUp({
        path: { season },
        query: { followUp, skip, take: MEMBERSHIP_PAGE_SIZE },
      }),
    ),

  recordForMember: (
    season: number,
    userId: string,
    body: RecordMembershipDto,
  ) =>
    runWithBody<MembershipDto>(() =>
      clubMembershipsControllerRecordForMember({
        path: { season, userId },
        body,
      }),
    ),

  /** A fixed message to the members who did nothing yet; `id` = one send. */
  remindNotRenewed: (season: number, id: string) =>
    runWithBody<ClubAnnouncementDto>(() =>
      clubMembershipsControllerRemindNotRenewed({
        path: { season },
        body: { id },
      }),
    ),

  /** 204: no body. */
  removeForMember: async (season: number, userId: string): Promise<void> => {
    await run(() =>
      clubMembershipsControllerRemoveForMember({ path: { season, userId } }),
    );
  },

  /** An older backend (404) or an odd body reads as « nothing offered ». */
  getMine: async (): Promise<MyMembershipCampaignDto[]> => {
    const data = await run<unknown>(async () => {
      const result = await clubMembershipsControllerGetMine();
      return result.response?.status === 404
        ? { data: [], response: result.response }
        : result;
    });
    return Array.isArray(data) ? (data as MyMembershipCampaignDto[]) : [];
  },

  chooseMine: (season: number, body: ChooseMembershipDto) =>
    runWithBody<MembershipDto>(() =>
      clubMembershipsControllerChooseMine({ path: { season }, body }),
    ),
};

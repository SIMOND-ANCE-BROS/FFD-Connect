// Side-effect: configures the generated OpenAPI client (baseUrl + auth + refresh).
import "../../api/client";
import {
  clubMembershipsControllerChooseMine,
  clubMembershipsControllerGetCampaign,
  clubMembershipsControllerGetFollowUp,
  clubMembershipsControllerGetMine,
  clubMembershipsControllerRecordForMember,
  clubMembershipsControllerRemoveForMember,
  clubMembershipsControllerSaveCampaign,
  type ChooseMembershipDto,
  type MembershipCampaignDto,
  type MembershipDto,
  type MembershipFollowUpPageDto,
  type MembershipFollowUpRowDto,
  type MembershipPlanDto,
  type MyMembershipCampaignDto,
  type RecordMembershipDto,
  type SaveMembershipCampaignDto,
} from "../../api/generated";
import { ERROR_MESSAGES } from "../../constants/errorMessages";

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

type Result<T> = {
  data?: T;
  error?: unknown;
  response?: { status: number };
};

/** These refusals carry a French message written for the user. */
const SERVER_EXPLAINED = new Set([400, 403, 404, 409]);

function messageOf({ error, response }: Result<unknown>): string {
  if (!response) return ERROR_MESSAGES.NETWORK_ERROR;
  const message = (error as { message?: unknown } | null | undefined)?.message;
  return SERVER_EXPLAINED.has(response.status) && typeof message === "string"
    ? message
    : ERROR_MESSAGES.OPERATION_FAILED;
}

/** Runs a call, or throws an Error whose message can be shown to the user. */
async function run<T>(call: () => Promise<Result<T>>): Promise<T | undefined> {
  let result: Result<T>;
  try {
    result = await call();
  } catch {
    throw new Error(ERROR_MESSAGES.NETWORK_ERROR);
  }
  if (result.error !== undefined) throw new Error(messageOf(result));
  return result.data;
}

async function runWithBody<T>(call: () => Promise<Result<T>>): Promise<T> {
  const data = await run(call);
  if (data === undefined) throw new Error(ERROR_MESSAGES.OPERATION_FAILED);
  return data;
}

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

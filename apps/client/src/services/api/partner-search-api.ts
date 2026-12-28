// Side-effect: configures the generated OpenAPI client (baseUrl + auth + refresh).
import "../../api/client";
import {
  partnerSearchControllerBlock,
  partnerSearchControllerBlocks,
  partnerSearchControllerCandidates,
  partnerSearchControllerChoose,
  partnerSearchControllerGetMine,
  partnerSearchControllerLeave,
  partnerSearchControllerMarkRead,
  partnerSearchControllerMatches,
  partnerSearchControllerMessages,
  partnerSearchControllerPhoto,
  partnerSearchControllerRemove,
  partnerSearchControllerRemovePhoto,
  partnerSearchControllerReport,
  partnerSearchControllerSave,
  partnerSearchControllerSend,
  partnerSearchControllerUnblock,
  type PartnerChoiceResultDto,
  type PartnerSearchBlockDto,
  type PartnerSearchCardDto,
  type PartnerSearchControllerCandidatesData,
  type PartnerSearchMatchDto,
  type PartnerSearchMeDto,
  type PartnerSearchMessageDto,
  type PartnerSearchMessagesDto,
  type PartnerSearchOwnProfileDto,
  type PartnerSearchTargetDto,
  type ReportPartnerDto,
  type SavePartnerSearchProfileDto,
} from "../../api/generated";
import { getAccessToken } from "../../api/tokenStore";
import { BACKEND_URL } from "../../config";
import { arrayBufferToBase64 } from "../../utils/arrayBufferToBase64";
import { appendFile } from "./appendFile";
import { type GeneratedResult, run, runWithBody } from "./generated-call";

export type {
  PartnerSearchBlockDto,
  PartnerSearchCardDto,
  PartnerSearchMatchDto,
  PartnerSearchMeDto,
  PartnerSearchMessageDto,
  PartnerSearchMessagesDto,
  PartnerSearchOwnProfileDto,
  PartnerSearchTargetDto,
  ReportPartnerDto,
  SavePartnerSearchProfileDto,
};
export type {
  PartnerSearchGoal,
  PartnerSearchLevelDto,
  PartnerSearchOwnPhotoDto,
  PartnerSearchPhotoStatus,
  PartnerSearchReportReason,
  PartnerSearchRole,
  PartnerSearchStyle,
} from "../../api/generated";

export type PartnerSearchFilters = NonNullable<
  PartnerSearchControllerCandidatesData["query"]
>;

/** Written by hand: the generated client cannot send a React Native file. */
async function postPhoto(uri: string): Promise<GeneratedResult<unknown>> {
  const form = new FormData();
  await appendFile(form, "photo", uri, "photo.jpg");
  const token = await getAccessToken();
  const response = await fetch(`${BACKEND_URL}/partner-search/me/photos`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token ?? ""}` },
    body: form,
  });
  const body: unknown = await response.json().catch(() => null);
  return response.ok ? { data: body, response } : { error: body, response };
}

/** Partner search between adult licensees (#8). */
export const PartnerSearchApi = {
  getMine: () =>
    runWithBody<PartnerSearchMeDto>(() => partnerSearchControllerGetMine()),

  save: (body: SavePartnerSearchProfileDto) =>
    run(() => partnerSearchControllerSave({ body })),

  /** Erases the profile, its photos and its conversations. */
  remove: () => run(() => partnerSearchControllerRemove()),

  addPhoto: (uri: string) => run(() => postPhoto(uri)),

  removePhoto: (id: string) =>
    run(() => partnerSearchControllerRemovePhoto({ path: { id } })),

  /**
   * A photo as a `data:` address. Read through the authenticated client and
   * kept in memory only: these pictures never reach the phone's image cache.
   */
  getPhoto: async (id: string): Promise<string> => {
    const bytes = await runWithBody<unknown>(() =>
      partnerSearchControllerPhoto({ path: { id }, parseAs: "arrayBuffer" }),
    );
    return `data:image/jpeg;base64,${arrayBufferToBase64(bytes as ArrayBuffer)}`;
  },

  getCandidates: (query: PartnerSearchFilters) =>
    runWithBody<PartnerSearchCardDto[]>(() =>
      partnerSearchControllerCandidates({ query }),
    ),

  choose: (profileId: string, liked: boolean) =>
    runWithBody<PartnerChoiceResultDto>(() =>
      partnerSearchControllerChoose({ body: { profileId, liked } }),
    ),

  getMatches: () =>
    runWithBody<PartnerSearchMatchDto[]>(() =>
      partnerSearchControllerMatches(),
    ),

  getMessages: (id: string, before?: string) =>
    runWithBody<PartnerSearchMessagesDto>(() =>
      partnerSearchControllerMessages({ path: { id }, query: { before } }),
    ),

  send: (id: string, body: string) =>
    runWithBody<PartnerSearchMessageDto>(() =>
      partnerSearchControllerSend({ path: { id }, body: { body } }),
    ),

  markRead: (id: string) =>
    run(() => partnerSearchControllerMarkRead({ path: { id } })),

  leave: (id: string) =>
    run(() => partnerSearchControllerLeave({ path: { id } })),

  getBlocks: () =>
    runWithBody<PartnerSearchBlockDto[]>(() => partnerSearchControllerBlocks()),

  block: (body: PartnerSearchTargetDto) =>
    run(() => partnerSearchControllerBlock({ body })),

  unblock: (id: string) =>
    run(() => partnerSearchControllerUnblock({ path: { id } })),

  report: (body: ReportPartnerDto) =>
    run(() => partnerSearchControllerReport({ body })),
};

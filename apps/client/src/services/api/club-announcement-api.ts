// Side-effect: configures the generated OpenAPI client (baseUrl + auth + refresh).
import "../../api/client";
import {
  clubAnnouncementsControllerList,
  clubAnnouncementsControllerSend,
  type ClubAnnouncementDto,
  type ClubAnnouncementsPageDto,
  type SendClubAnnouncementDto,
} from "../../api/generated";
import { runWithBody } from "./generated-call";

export type {
  ClubAnnouncementDto,
  ClubAnnouncementsPageDto,
  SendClubAnnouncementDto,
};

export const CLUB_ANNOUNCEMENTS_PAGE_SIZE = 20;

/** Announcements of a club to its members (#646). */
export const ClubAnnouncementApi = {
  list: (skip: number) =>
    runWithBody<ClubAnnouncementsPageDto>(() =>
      clubAnnouncementsControllerList({
        query: { skip, take: CLUB_ANNOUNCEMENTS_PAGE_SIZE },
      }),
    ),

  send: (body: SendClubAnnouncementDto) =>
    runWithBody<ClubAnnouncementDto>(() =>
      clubAnnouncementsControllerSend({ body }),
    ),
};

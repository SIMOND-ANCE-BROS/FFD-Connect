import {
  BadRequestException,
  ConflictException,
  Injectable,
} from "@nestjs/common";
import { NotificationType, Prisma } from "@prisma/client";
import { notifiableAccountWhere } from "../auth/account-status";
import { ClubsService } from "../clubs/clubs.service";
import type { PaginationParamsDto } from "../common/dto/pagination-params.dto";
import { createPaginatedResponse } from "../common/utils/pagination.util";
import { clubLicenseesWhere } from "../competitions/competition-organizer";
import { PrismaService } from "../prisma/prisma.service";
import { announcementSelect, idOnlySelect } from "../utils/prisma-selects";
import {
  ANNOUNCEMENT_MAX_RECIPIENTS,
  AnnouncementDeliveryService,
  type AnnouncementRow,
} from "./announcement-delivery.service";
import type {
  ClubAnnouncementDto,
  ClubAnnouncementsPageDto,
  SendClubAnnouncementDto,
} from "./dto/club-announcement.dto";

/** A phone that rings too often gets its notifications switched off. */
export const CLUB_ANNOUNCEMENTS_PER_DAY = 3;

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_TAKE = 20;

function toDto(row: AnnouncementRow): ClubAnnouncementDto {
  const { id, title, body, recipientCount, sentBy, createdAt } = row;
  return {
    id,
    title,
    body,
    recipientCount,
    sentByName: sentBy ? `${sentBy.firstName} ${sentBy.lastName}` : null,
    createdAt,
  };
}

/**
 * Announcements a club sends to its members (#646). The club only learns HOW
 * MANY members received one, never who: some of them are minors.
 */
@Injectable()
export class ClubAnnouncementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clubsService: ClubsService,
    private readonly delivery: AnnouncementDeliveryService,
  ) {}

  async list(
    clubUserId: string,
    { skip = 0, take = DEFAULT_TAKE }: PaginationParamsDto,
  ): Promise<ClubAnnouncementsPageDto> {
    const clubId = await this.clubsService.getClubIdForOrganizer(clubUserId);
    const where = { sentByClubId: clubId };
    const [rows, total, memberCount, remainingToday] = await Promise.all([
      this.prisma.announcement.findMany({
        where,
        select: announcementSelect,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take,
      }),
      this.prisma.announcement.count({ where }),
      this.prisma.user.count({ where: await this.audienceWhere(clubUserId) }),
      this.remainingToday(clubId),
    ]);
    return {
      ...createPaginatedResponse(rows.map(toDto), total, skip, take),
      memberCount,
      remainingToday,
    };
  }

  /** To every member, or only to those also matching `narrowedTo`. */
  async send(
    clubUserId: string,
    { id, title, body }: SendClubAnnouncementDto,
    narrowedTo?: { where: Prisma.UserWhereInput; noneMessage: string },
  ): Promise<ClubAnnouncementDto> {
    const clubId = await this.clubsService.getClubIdForOrganizer(clubUserId);
    // Before the daily limit: a retry of the last allowed one was sent.
    if (
      await this.prisma.announcement.findUnique({
        where: { id },
        select: idOnlySelect,
      })
    ) {
      throw new ConflictException("Cette annonce a déjà été envoyée.");
    }
    if ((await this.remainingToday(clubId)) === 0) {
      throw new BadRequestException(
        `Votre club a déjà envoyé ${CLUB_ANNOUNCEMENTS_PER_DAY} annonces en 24 heures. Réessayez plus tard.`,
      );
    }
    const [club, recipients] = await Promise.all([
      this.prisma.club.findUniqueOrThrow({
        where: { id: clubId },
        select: { name: true },
      }),
      this.prisma.user.findMany({
        where: {
          AND: [await this.audienceWhere(clubUserId), narrowedTo?.where ?? {}],
        },
        select: idOnlySelect,
        take: ANNOUNCEMENT_MAX_RECIPIENTS,
      }),
    ]);
    if (recipients.length === 0) {
      throw new BadRequestException(
        narrowedTo?.noneMessage ??
          "Aucun membre de votre club n'utilise encore l'application.",
      );
    }
    const row = await this.delivery.deliver({
      announcement: {
        id,
        title,
        body,
        clubId,
        clubName: club.name,
        sentByClubId: clubId,
        sentById: clubUserId,
      },
      // Members must see at a glance who is writing.
      notificationTitle: `${club.name} : ${title}`,
      userIds: recipients.map((recipient) => recipient.id),
      type: NotificationType.CLUB_ANNOUNCEMENT,
    });
    return toDto(row);
  }

  private async remainingToday(clubId: string): Promise<number> {
    const sent = await this.prisma.announcement.count({
      where: {
        sentByClubId: clubId,
        createdAt: { gt: new Date(Date.now() - DAY_MS) },
      },
    });
    return Math.max(0, CLUB_ANNOUNCEMENTS_PER_DAY - sent);
  }

  /** Current licensees of the club who may be notified, the sender aside. */
  private async audienceWhere(
    clubUserId: string,
  ): Promise<Prisma.UserWhereInput> {
    return {
      AND: [
        notifiableAccountWhere,
        { isStoreReview: false, id: { not: clubUserId } },
        await clubLicenseesWhere(this.prisma, clubUserId),
      ],
    };
  }
}

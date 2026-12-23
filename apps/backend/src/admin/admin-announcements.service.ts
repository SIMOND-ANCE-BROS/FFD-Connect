import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { NotificationType, Prisma } from "@prisma/client";
import {
  ANNOUNCEMENT_MAX_RECIPIENTS,
  AnnouncementDeliveryService,
  type AnnouncementRow,
} from "../announcements/announcement-delivery.service";
import { notifiableAccountWhere } from "../auth/account-status";
import type { PaginationParamsDto } from "../common/dto/pagination-params.dto";
import { createPaginatedResponse } from "../common/utils/pagination.util";
import { PrismaService } from "../prisma/prisma.service";
import { announcementSelect, idOnlySelect } from "../utils/prisma-selects";
import { AdminAuditService } from "./admin-audit.service";
import type {
  AnnouncementAudienceCountDto,
  AnnouncementAudienceDto,
  AnnouncementDto,
  AnnouncementsPageDto,
  SendAnnouncementDto,
} from "./dto/admin-announcements.dto";

const DEFAULT_TAKE = 20;

/** Clubs write to their own members in the same table (#646). */
const FROM_BACK_OFFICE = { sentByClubId: null } as const;

function toDto({ sentBy, ...row }: AnnouncementRow): AnnouncementDto {
  return {
    ...row,
    sentByName: sentBy ? `${sentBy.firstName} ${sentBy.lastName}` : null,
  };
}

/**
 * Accounts an announcement reaches: those that may be notified, without the
 * App Store / Google Play review account, narrowed to a discipline, a club
 * and / or the clubs of a committee (a regional one includes its departments).
 */
function audienceWhere(audience: AnnouncementAudienceDto) {
  return {
    ...notifiableAccountWhere,
    isStoreReview: false,
    ...(audience.clubId ? { clubId: audience.clubId } : {}),
    ...(audience.committeeId
      ? {
          club: {
            OR: [
              { committeeId: audience.committeeId },
              { committee: { parentId: audience.committeeId } },
            ],
          },
        }
      : {}),
    ...(audience.disciplineCode
      ? {
          disciplines: {
            some: { discipline: { code: audience.disciplineCode } },
          },
        }
      : {}),
  } satisfies Prisma.UserWhereInput;
}

/** Announcements composed in the back-office and sent to an audience (#648). */
@Injectable()
export class AdminAnnouncementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
    private readonly delivery: AnnouncementDeliveryService,
  ) {}

  async countAudience(
    audience: AnnouncementAudienceDto,
  ): Promise<AnnouncementAudienceCountDto> {
    await this.describeAudience(audience);
    return {
      recipientCount: await this.prisma.user.count({
        where: audienceWhere(audience),
      }),
    };
  }

  async list({
    skip = 0,
    take = DEFAULT_TAKE,
  }: PaginationParamsDto): Promise<AnnouncementsPageDto> {
    const [rows, total] = await Promise.all([
      this.prisma.announcement.findMany({
        where: FROM_BACK_OFFICE,
        select: announcementSelect,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take,
      }),
      this.prisma.announcement.count({ where: FROM_BACK_OFFICE }),
    ]);
    return createPaginatedResponse(rows.map(toDto), total, skip, take);
  }

  async send(
    actorId: string,
    dto: SendAnnouncementDto,
  ): Promise<AnnouncementDto> {
    const [target, competitionTitle] = await Promise.all([
      this.describeAudience(dto),
      this.competitionTitle(dto.competitionId),
    ]);
    const recipients = await this.prisma.user.findMany({
      where: audienceWhere(dto),
      select: idOnlySelect,
      take: ANNOUNCEMENT_MAX_RECIPIENTS + 1,
    });
    if (recipients.length === 0) {
      throw new BadRequestException(
        "Aucun compte ne correspond à cette cible.",
      );
    }
    if (recipients.length > ANNOUNCEMENT_MAX_RECIPIENTS) {
      throw new BadRequestException(
        `Cette cible dépasse ${ANNOUNCEMENT_MAX_RECIPIENTS} comptes : choisissez une cible plus précise.`,
      );
    }
    const userIds = recipients.map(({ id }) => id);

    const labels = { ...target, competitionTitle };
    const row = await this.delivery.deliver({
      announcement: {
        id: dto.id,
        title: dto.title,
        body: dto.body,
        disciplineCode: dto.disciplineCode ?? null,
        clubId: dto.clubId ?? null,
        committeeId: dto.committeeId ?? null,
        competitionId: dto.competitionId ?? null,
        ...labels,
        sentById: actorId,
      },
      userIds,
      type: NotificationType.FEDERATION_ANNOUNCEMENT,
      data: dto.competitionId ? { competitionId: dto.competitionId } : {},
      onWritten: (tx) =>
        this.audit.record(tx, {
          actorId,
          action: "ANNOUNCEMENT_SEND",
          targetType: "ANNOUNCEMENT",
          targetId: dto.id,
          after: {
            title: dto.title,
            discipline: labels.disciplineLabel,
            club: labels.clubName,
            committee: labels.committeeName,
            recipientCount: userIds.length,
          },
        }),
    });
    return toDto(row);
  }

  /** Labels of the target, kept in the history. Refuses an unknown one. */
  private async describeAudience({
    disciplineCode,
    clubId,
    committeeId,
  }: AnnouncementAudienceDto): Promise<{
    disciplineLabel: string | null;
    clubName: string | null;
    committeeName: string | null;
  }> {
    const [discipline, club, committee] = await Promise.all([
      disciplineCode
        ? this.prisma.discipline.findUnique({
            where: { code: disciplineCode },
            select: { label: true },
          })
        : null,
      clubId
        ? this.prisma.club.findUnique({
            where: { id: clubId },
            select: { name: true },
          })
        : null,
      committeeId
        ? this.prisma.committee.findUnique({
            where: { id: committeeId },
            select: { name: true },
          })
        : null,
    ]);
    if (disciplineCode && !discipline) {
      throw new NotFoundException("Discipline introuvable.");
    }
    if (clubId && !club) throw new NotFoundException("Club introuvable.");
    if (committeeId && !committee) {
      throw new NotFoundException("Comité introuvable.");
    }
    return {
      disciplineLabel: discipline?.label ?? null,
      clubName: club?.name ?? null,
      committeeName: committee?.name ?? null,
    };
  }

  private async competitionTitle(id?: string): Promise<string | null> {
    if (!id) return null;
    const competition = await this.prisma.competition.findUnique({
      where: { id },
      select: { title: true },
    });
    if (!competition) throw new NotFoundException("Compétition introuvable.");
    return competition.title;
  }
}

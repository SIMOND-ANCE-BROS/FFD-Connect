import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { NotificationType, Prisma } from "@prisma/client";
import { notifiableAccountWhere } from "../auth/account-status";
import type { PaginationParamsDto } from "../common/dto/pagination-params.dto";
import { createPaginatedResponse } from "../common/utils/pagination.util";
import { NotificationsService } from "../notifications/notifications.service";
import { PrismaService } from "../prisma/prisma.service";
import { getErrorMessage, getErrorStack } from "../utils/error.utils";
import { announcementSelect, idOnlySelect } from "../utils/prisma-selects";
import { AdminAuditService } from "./admin-audit.service";
import type {
  AnnouncementAudienceCountDto,
  AnnouncementAudienceDto,
  AnnouncementDto,
  AnnouncementsPageDto,
  SendAnnouncementDto,
} from "./dto/admin-announcements.dto";

/** Safety bound of one send: above it, the audience has to be narrowed. */
export const ANNOUNCEMENT_MAX_RECIPIENTS = 10_000;

/** Rows of the in-app feed written per statement. */
const FEED_CHUNK = 1_000;

const TRANSACTION_TIMEOUT_MS = 30_000;
const DEFAULT_TAKE = 20;

type AnnouncementRow = Prisma.AnnouncementGetPayload<{
  select: typeof announcementSelect;
}>;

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
  private readonly logger = new Logger(AdminAnnouncementsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
    private readonly notifications: NotificationsService,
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
        select: announcementSelect,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take,
      }),
      this.prisma.announcement.count(),
    ]);
    return createPaginatedResponse(rows.map(toDto), total, skip, take);
  }

  /**
   * Writes the announcement, its audit row and the in-app feed of every
   * recipient in one transaction, then answers: the pushes go out afterwards,
   * they can take longer than an HTTP request should.
   */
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
    const data: Record<string, string> = {
      type: NotificationType.FEDERATION_ANNOUNCEMENT,
      ...(dto.competitionId ? { competitionId: dto.competitionId } : {}),
    };

    const row = await this.write(actorId, dto, userIds, data, {
      ...target,
      competitionTitle,
    });
    void this.push(dto, userIds, data);
    return toDto(row);
  }

  private async write(
    actorId: string,
    dto: SendAnnouncementDto,
    userIds: readonly string[],
    data: Record<string, string>,
    labels: {
      disciplineLabel: string | null;
      clubName: string | null;
      committeeName: string | null;
      competitionTitle: string | null;
    },
  ): Promise<AnnouncementRow> {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const row = await tx.announcement.create({
            data: {
              id: dto.id,
              title: dto.title,
              body: dto.body,
              disciplineCode: dto.disciplineCode ?? null,
              clubId: dto.clubId ?? null,
              committeeId: dto.committeeId ?? null,
              competitionId: dto.competitionId ?? null,
              ...labels,
              recipientCount: userIds.length,
              sentById: actorId,
            },
            select: announcementSelect,
          });
          for (let i = 0; i < userIds.length; i += FEED_CHUNK) {
            await tx.notification.createMany({
              data: userIds.slice(i, i + FEED_CHUNK).map((userId) => ({
                userId,
                type: NotificationType.FEDERATION_ANNOUNCEMENT,
                title: dto.title,
                body: dto.body,
                data,
              })),
            });
          }
          await this.audit.record(tx, {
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
          });
          return row;
        },
        { timeout: TRANSACTION_TIMEOUT_MS },
      );
    } catch (error: unknown) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictException("Cette annonce a déjà été envoyée.");
      }
      throw error;
    }
  }

  /** Never rejects: nothing awaits it. `pushCount` stays null on a failure. */
  private async push(
    { id, title, body }: SendAnnouncementDto,
    userIds: readonly string[],
    data: Record<string, string>,
  ): Promise<void> {
    try {
      const { sent } = await this.notifications.pushToUsers(
        userIds,
        NotificationType.FEDERATION_ANNOUNCEMENT,
        title,
        body,
        data,
      );
      await this.prisma.announcement.update({
        where: { id },
        data: { pushCount: sent },
        select: idOnlySelect,
      });
    } catch (error: unknown) {
      this.logger.error(
        `Push of announcement ${id} failed: ${getErrorMessage(error)}`,
        getErrorStack(error),
      );
    }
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

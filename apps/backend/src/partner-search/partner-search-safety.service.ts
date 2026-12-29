import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PartnerSearchReportStatus, Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import {
  idOnlySelect,
  partnerSearchBlockSelect,
  partnerSearchMessageSelect,
} from "../utils/prisma-selects";
import type {
  PartnerSearchBlockDto,
  PartnerSearchTargetDto,
  ReportPartnerDto,
} from "./dto/partner-search.dto";
import { PartnerSearchAccessService } from "./partner-search-access.service";
import { closeConversation } from "./partner-search-conversation.service";
import { PartnerSearchNotificationService } from "./partner-search-notification.service";
import { partnerDisplayName } from "./partner-search.mapper";
import { PARTNER_SEARCH_REPORT_MESSAGES } from "./partner-search.constants";

/** Message copied into a report: who wrote it, seen from the reporter. */
export interface ReportedMessage {
  fromReporter: boolean;
  body: string;
  createdAt: string;
}

/** Blocking and reporting (#8). Neither tells the other person. */
@Injectable()
export class PartnerSearchSafetyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: PartnerSearchAccessService,
    private readonly notifications: PartnerSearchNotificationService,
  ) {}

  async listBlocks(userId: string): Promise<PartnerSearchBlockDto[]> {
    const blocks = await this.prisma.partnerSearchBlock.findMany({
      where: { blockerId: userId },
      select: partnerSearchBlockSelect,
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return blocks.map(({ id, createdAt, blocked }) => ({
      id,
      createdAt,
      displayName: partnerDisplayName(blocked),
    }));
  }

  async block(userId: string, dto: PartnerSearchTargetDto): Promise<void> {
    const blockedId = await this.resolveTarget(userId, dto);
    await this.prisma.$transaction(async (tx) => {
      await tx.partnerSearchBlock.createMany({
        data: [{ blockerId: userId, blockedId }],
        skipDuplicates: true,
      });
      await closeConversation(tx, userId, blockedId);
    });
  }

  async unblock(userId: string, blockId: string): Promise<void> {
    const { count } = await this.prisma.partnerSearchBlock.deleteMany({
      where: { id: blockId, blockerId: userId },
    });
    if (count === 0) throw new NotFoundException("Blocage introuvable");
  }

  async report(userId: string, dto: ReportPartnerDto): Promise<void> {
    const reportedId = await this.resolveTarget(userId, dto);
    const already = await this.prisma.partnerSearchReport.count({
      where: {
        reporterId: userId,
        reportedId,
        status: PartnerSearchReportStatus.OPEN,
      },
    });
    if (already > 0) {
      throw new ConflictException(
        "Votre signalement est déjà en cours de vérification.",
      );
    }
    await this.prisma.partnerSearchReport.create({
      data: {
        reporterId: userId,
        reportedId,
        reason: dto.reason,
        comment: dto.comment ? dto.comment : null,
        messages: await this.copyMessages(userId, reportedId),
      },
      select: idOnlySelect,
    });
    void this.notifications.notifyModerators("reportToReview");
  }

  /** Oldest first, as they are read. */
  private async copyMessages(
    userId: string,
    otherId: string,
  ): Promise<Prisma.InputJsonValue> {
    const [userAId, userBId] = [userId, otherId].sort();
    const rows = await this.prisma.partnerSearchMessage.findMany({
      where: { match: { userAId, userBId } },
      select: partnerSearchMessageSelect,
      orderBy: { createdAt: "desc" },
      take: PARTNER_SEARCH_REPORT_MESSAGES,
    });
    return rows.reverse().map((row) => ({
      fromReporter: row.senderId === userId,
      body: row.body,
      createdAt: row.createdAt.toISOString(),
    })) satisfies ReportedMessage[];
  }

  /** Account behind a profile or a conversation of this dancer. */
  private async resolveTarget(
    userId: string,
    { profileId, matchId }: PartnerSearchTargetDto,
  ): Promise<string> {
    if (Boolean(profileId) === Boolean(matchId)) {
      throw new BadRequestException("Indiquez un profil ou une discussion.");
    }
    await this.access.assertAllowed(userId);
    const target = matchId
      ? await this.partnerOf(userId, matchId)
      : (
          await this.prisma.partnerSearchProfile.findUnique({
            where: { id: profileId },
            select: { userId: true },
          })
        )?.userId;
    if (!target || target === userId) {
      throw new NotFoundException("Ce profil n'est plus disponible.");
    }
    return target;
  }

  private async partnerOf(
    userId: string,
    matchId: string,
  ): Promise<string | undefined> {
    const match = await this.prisma.partnerSearchMatch.findFirst({
      where: { id: matchId, OR: [{ userAId: userId }, { userBId: userId }] },
      select: { userAId: true, userBId: true },
    });
    if (!match) return undefined;
    return match.userAId === userId ? match.userBId : match.userAId;
  }
}

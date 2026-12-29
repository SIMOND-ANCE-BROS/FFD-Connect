import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PartnerSearchRole, Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import {
  idOnlySelect,
  partnerSearchCandidateSelect,
  partnerSearchOwnProfileSelect,
} from "../utils/prisma-selects";
import type {
  ChoosePartnerDto,
  ListPartnerCandidatesQueryDto,
  PartnerChoiceResultDto,
  PartnerSearchCardDto,
} from "./dto/partner-search.dto";
import { PartnerSearchAccessService } from "./partner-search-access.service";
import {
  eligibleAccountWhere,
  partnerSearchRefusal,
} from "./partner-search-eligibility";
import { PartnerSearchNotificationService } from "./partner-search-notification.service";
import { toPartnerCard } from "./partner-search.mapper";
import {
  PARTNER_SEARCH_PAGE,
  PARTNER_SEARCH_PASS_DAYS,
} from "./partner-search.constants";

const DAY_MS = 24 * 60 * 60 * 1000;
const NO_PROFILE = "Enregistrez d'abord votre profil.";
const HIDDEN_PROFILE = "Rendez votre profil visible pour voir les autres.";

/** Both roles suit: what I look for, and what they look for. */
function reciprocalRoles(mine: {
  danceRole: PartnerSearchRole;
  seekingRole: PartnerSearchRole;
}): Prisma.PartnerSearchProfileWhereInput {
  const { BOTH } = PartnerSearchRole;
  return {
    ...(mine.seekingRole !== BOTH && {
      danceRole: { in: [mine.seekingRole, BOTH] },
    }),
    ...(mine.danceRole !== BOTH && {
      seekingRole: { in: [mine.danceRole, BOTH] },
    }),
  };
}

/** The deck of profiles and the choices made on it (#8). */
@Injectable()
export class PartnerSearchDiscoveryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: PartnerSearchAccessService,
    private readonly notifications: PartnerSearchNotificationService,
  ) {}

  async candidates(
    userId: string,
    query: ListPartnerCandidatesQueryDto,
  ): Promise<PartnerSearchCardDto[]> {
    await this.access.assertAllowed(userId);
    const mine = await this.visibleProfileOf(userId);
    const now = new Date();
    const passedSince = new Date(
      now.getTime() - PARTNER_SEARCH_PASS_DAYS * DAY_MS,
    );
    const rows = await this.prisma.partnerSearchProfile.findMany({
      where: {
        visible: true,
        userId: { not: userId },
        styles: query.style ? { has: query.style } : { hasSome: mine.styles },
        ...(query.region && { region: query.region }),
        ...reciprocalRoles(mine),
        heightCm: {
          ...(mine.minHeightCm !== null && { gte: mine.minHeightCm }),
          ...(mine.maxHeightCm !== null && { lte: mine.maxHeightCm }),
        },
        AND: [
          {
            OR: [
              { minHeightCm: null },
              { minHeightCm: { lte: mine.heightCm } },
            ],
          },
          {
            OR: [
              { maxHeightCm: null },
              { maxHeightCm: { gte: mine.heightCm } },
            ],
          },
        ],
        user: {
          ...eligibleAccountWhere(now),
          partnerSearchChoicesReceived: {
            none: {
              fromUserId: userId,
              OR: [{ liked: true }, { createdAt: { gte: passedSince } }],
            },
          },
          partnerSearchBlocksMade: { none: { blockedId: userId } },
          partnerSearchBlocksReceived: { none: { blockerId: userId } },
        },
      },
      select: partnerSearchCandidateSelect,
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      // More than a page: the age is only certain once each account is read.
      take: PARTNER_SEARCH_PAGE * 3,
    });
    return rows
      .filter((row) => partnerSearchRefusal(row.user, now) === null)
      .slice(0, PARTNER_SEARCH_PAGE)
      .map((row) => toPartnerCard(row, row.user));
  }

  async choose(
    userId: string,
    dto: ChoosePartnerDto,
  ): Promise<PartnerChoiceResultDto> {
    await this.access.assertAllowed(userId);
    await this.visibleProfileOf(userId);
    const target = await this.prisma.partnerSearchProfile.findUnique({
      where: { id: dto.profileId },
      select: partnerSearchCandidateSelect,
    });
    const otherId = target?.user.id;
    if (
      !target?.visible ||
      !otherId ||
      otherId === userId ||
      target.user.disabledAt ||
      partnerSearchRefusal(target.user) !== null ||
      (await this.access.isBlocked(userId, otherId))
    ) {
      throw new NotFoundException("Ce profil n'est plus disponible.");
    }
    const { matchId, isNew } = await this.record(userId, otherId, dto.liked);
    if (matchId && isNew) {
      void this.notifications.notifyDancer(otherId, "match", matchId);
    }
    return { matchId };
  }

  private record(
    userId: string,
    otherId: string,
    liked: boolean,
  ): Promise<{ matchId: string | null; isNew: boolean }> {
    const [userAId, userBId] = [userId, otherId].sort();
    const pair = { userAId_userBId: { userAId, userBId } };
    return this.prisma.$transaction(async (tx) => {
      // Two crossed choices at once: without the locks, each would miss the
      // other and no conversation would open.
      await tx.$queryRaw`SELECT "id" FROM "PartnerSearchProfile" WHERE "userId" IN (${userAId}, ${userBId}) ORDER BY "userId" FOR UPDATE`;
      const existing = await tx.partnerSearchMatch.findUnique({
        where: pair,
        select: { id: true, closedAt: true },
      });
      if (existing && !existing.closedAt) {
        return { matchId: existing.id, isNew: false };
      }
      await tx.partnerSearchChoice.upsert({
        where: {
          fromUserId_toUserId: { fromUserId: userId, toUserId: otherId },
        },
        create: { fromUserId: userId, toUserId: otherId, liked },
        update: { liked, createdAt: new Date() },
        select: idOnlySelect,
      });
      if (!liked) return { matchId: null, isNew: false };
      const reciprocal = await tx.partnerSearchChoice.count({
        where: { fromUserId: otherId, toUserId: userId, liked: true },
      });
      if (reciprocal === 0) return { matchId: null, isNew: false };
      // Chosen again after a conversation one of them left: a new one opens.
      if (existing) {
        await tx.partnerSearchMatch.delete({ where: { id: existing.id } });
      }
      const match = await tx.partnerSearchMatch.create({
        data: { userAId, userBId },
        select: idOnlySelect,
      });
      return { matchId: match.id, isNew: true };
    });
  }

  private async visibleProfileOf(userId: string) {
    const mine = await this.prisma.partnerSearchProfile.findUnique({
      where: { userId },
      select: partnerSearchOwnProfileSelect,
    });
    if (!mine) throw new ConflictException(NO_PROFILE);
    if (!mine.visible) throw new ConflictException(HIDDEN_PROFILE);
    return mine;
  }
}

import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import {
  idOnlySelect,
  partnerSearchMatchListSelect,
  partnerSearchMessageSelect,
} from "../utils/prisma-selects";
import type {
  PartnerSearchMatchDto,
  PartnerSearchMessageDto,
  PartnerSearchMessagesDto,
} from "./dto/partner-search.dto";
import { PartnerSearchAccessService } from "./partner-search-access.service";
import { PartnerSearchNotificationService } from "./partner-search-notification.service";
import { assertAcceptableText } from "./partner-search-text";
import { PARTNER_SEARCH_MESSAGES_PAGE } from "./partner-search.constants";
import {
  isMatchClosed,
  otherUserId,
  toMatchDto,
  toMessageDto,
} from "./partner-search.mapper";

const MAX_CONVERSATIONS = 100;

/** Conversations this person still has: not the ones they left. */
const conversationsOf = (
  userId: string,
): Prisma.PartnerSearchMatchWhereInput => ({
  AND: [
    { OR: [{ userAId: userId }, { userBId: userId }] },
    { OR: [{ closedById: null }, { closedById: { not: userId } }] },
  ],
});

/** Messages between two dancers who chose each other (#8). */
@Injectable()
export class PartnerSearchConversationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: PartnerSearchAccessService,
    private readonly notifications: PartnerSearchNotificationService,
  ) {}

  async list(userId: string): Promise<PartnerSearchMatchDto[]> {
    await this.access.assertAllowed(userId);
    const matches = await this.prisma.partnerSearchMatch.findMany({
      where: conversationsOf(userId),
      select: partnerSearchMatchListSelect,
      orderBy: [{ lastActivityAt: "desc" }, { id: "asc" }],
      take: MAX_CONVERSATIONS,
    });
    return matches.map((match) => toMatchDto(match, userId));
  }

  async messages(
    userId: string,
    matchId: string,
    before?: string,
  ): Promise<PartnerSearchMessagesDto> {
    await this.access.assertAllowed(userId);
    const match = await this.findOwn(userId, matchId);
    // A cursor of another conversation would silently start from the top.
    if (
      before &&
      (await this.prisma.partnerSearchMessage.count({
        where: { id: before, matchId },
      })) === 0
    ) {
      throw new NotFoundException("Message introuvable");
    }
    const rows = await this.prisma.partnerSearchMessage.findMany({
      where: { matchId },
      select: partnerSearchMessageSelect,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...(before && { cursor: { id: before }, skip: 1 }),
      take: PARTNER_SEARCH_MESSAGES_PAGE + 1,
    });
    return {
      items: rows
        .slice(0, PARTNER_SEARCH_MESSAGES_PAGE)
        .map((row) => toMessageDto(row, userId)),
      hasMore: rows.length > PARTNER_SEARCH_MESSAGES_PAGE,
      match: toMatchDto(match, userId),
    };
  }

  async send(
    userId: string,
    matchId: string,
    body: string,
  ): Promise<PartnerSearchMessageDto> {
    await this.access.assertAllowed(userId);
    const match = await this.findOwn(userId, matchId);
    const recipientId = otherUserId(match, userId);
    if (isMatchClosed(match, userId)) {
      throw new ConflictException("Cette discussion est terminée.");
    }
    assertAcceptableText(body);
    const { message, alreadyWaiting } = await this.prisma.$transaction(
      async (tx) => {
        const now = new Date();
        // Conditional: the other one may be leaving at this very moment.
        const { count } = await tx.partnerSearchMatch.updateMany({
          where: { id: matchId, closedAt: null },
          data: { lastActivityAt: now },
        });
        if (count === 0) {
          throw new ConflictException("Cette discussion est terminée.");
        }
        const waiting = await tx.partnerSearchMessage.count({
          where: { matchId, senderId: userId, readAt: null },
        });
        return {
          alreadyWaiting: waiting > 0,
          message: await tx.partnerSearchMessage.create({
            data: { matchId, senderId: userId, body, createdAt: now },
            select: partnerSearchMessageSelect,
          }),
        };
      },
    );
    // One push until they read: ten short messages are not ten notifications.
    if (!alreadyWaiting) {
      void this.notifications.notifyDancer(recipientId, "message", matchId);
    }
    return toMessageDto(message, userId);
  }

  async markRead(userId: string, matchId: string): Promise<void> {
    await this.access.assertAllowed(userId);
    await this.findOwn(userId, matchId);
    await this.prisma.partnerSearchMessage.updateMany({
      where: { matchId, senderId: { not: userId }, readAt: null },
      data: { readAt: new Date() },
    });
  }

  /** Leaves the conversation: at once for me, read-only for the other. */
  async leave(userId: string, matchId: string): Promise<void> {
    const match = await this.findOwn(userId, matchId);
    // Already left by the other one: nobody needs it any more.
    if (match.closedAt) {
      await this.prisma.partnerSearchMatch.deleteMany({
        where: { id: matchId },
      });
      return;
    }
    await this.prisma.$transaction((tx) =>
      closeConversation(tx, userId, otherUserId(match, userId)),
    );
  }

  private async findOwn(userId: string, matchId: string) {
    const match = await this.prisma.partnerSearchMatch.findFirst({
      where: { id: matchId, ...conversationsOf(userId) },
      select: partnerSearchMatchListSelect,
    });
    if (!match) throw new NotFoundException("Discussion introuvable");
    return match;
  }
}

/** Closes the conversation of a pair, if any, and withdraws the choice. */
export async function closeConversation(
  tx: Prisma.TransactionClient,
  userId: string,
  otherId: string,
): Promise<void> {
  const [userAId, userBId] = [userId, otherId].sort();
  const now = new Date();
  await tx.partnerSearchMatch.updateMany({
    where: { userAId, userBId, closedAt: null },
    data: { closedAt: now, closedById: userId },
  });
  await tx.partnerSearchChoice.upsert({
    where: { fromUserId_toUserId: { fromUserId: userId, toUserId: otherId } },
    create: { fromUserId: userId, toUserId: otherId, liked: false },
    update: { liked: false, createdAt: now },
    select: idOnlySelect,
  });
}

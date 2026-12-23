import { ConflictException, Injectable, Logger } from "@nestjs/common";
import { NotificationType, Prisma } from "@prisma/client";
import { NotificationsService } from "../notifications/notifications.service";
import { PrismaService } from "../prisma/prisma.service";
import { getErrorMessage, getErrorStack } from "../utils/error.utils";
import { announcementSelect, idOnlySelect } from "../utils/prisma-selects";

/** Safety bound of one send: above it, the audience has to be narrowed. */
export const ANNOUNCEMENT_MAX_RECIPIENTS = 10_000;

/** Rows of the in-app feed written per statement. */
const FEED_CHUNK = 1_000;

const TRANSACTION_TIMEOUT_MS = 30_000;

export type AnnouncementRow = Prisma.AnnouncementGetPayload<{
  select: typeof announcementSelect;
}>;

interface Delivery {
  announcement: Omit<
    Prisma.AnnouncementUncheckedCreateInput,
    "recipientCount" | "pushCount" | "createdAt"
  >;
  /** Title the recipients see, when it differs from the one in the history. */
  notificationTitle?: string;
  userIds: readonly string[];
  type: NotificationType;
  /** Extra payload of the notification, next to its type. */
  data?: Record<string, string>;
  /** Runs in the same transaction, e.g. to write an audit row. */
  onWritten?: (tx: Prisma.TransactionClient) => Promise<unknown>;
}

/** Delivers an announcement, from the back-office (#648) or a club (#646). */
@Injectable()
export class AnnouncementDeliveryService {
  private readonly logger = new Logger(AnnouncementDeliveryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * Writes the announcement and the in-app feed of every recipient in one
   * transaction, then answers: the pushes go out afterwards, they can take
   * longer than an HTTP request should. The same id sent twice is refused.
   */
  async deliver(delivery: Delivery): Promise<AnnouncementRow> {
    const data = { type: delivery.type, ...delivery.data };
    const row = await this.write(delivery, data);
    void this.push(delivery, data);
    return row;
  }

  private async write(
    { announcement, notificationTitle, userIds, type, onWritten }: Delivery,
    data: Record<string, string>,
  ): Promise<AnnouncementRow> {
    const { body } = announcement;
    const title = notificationTitle ?? announcement.title;
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const row = await tx.announcement.create({
            data: { ...announcement, recipientCount: userIds.length },
            select: announcementSelect,
          });
          for (let i = 0; i < userIds.length; i += FEED_CHUNK) {
            await tx.notification.createMany({
              data: userIds
                .slice(i, i + FEED_CHUNK)
                .map((userId) => ({ userId, type, title, body, data })),
            });
          }
          await onWritten?.(tx);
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
    { announcement, notificationTitle, userIds, type }: Delivery,
    data: Record<string, string>,
  ): Promise<void> {
    const { id, title, body } = announcement;
    try {
      const { sent } = await this.notifications.pushToUsers(
        userIds,
        type,
        notificationTitle ?? title,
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
}

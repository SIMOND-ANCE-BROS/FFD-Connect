import { Injectable, Logger } from "@nestjs/common";
import { NotificationType } from "@prisma/client";
import {
  adminRecipientsOrderBy,
  adminRecipientsWhere,
  MAX_ADMINS_NOTIFIED,
} from "../notifications/admin-recipients";
import { NotificationsService } from "../notifications/notifications.service";
import { PrismaService } from "../prisma/prisma.service";
import { getErrorMessage } from "../utils/error.utils";
import { idOnlySelect } from "../utils/prisma-selects";

/**
 * Push copy of the partner search (#8). Shown on a lock screen: no name, no
 * message, no reason.
 */
export const PARTNER_SEARCH_PUSH_COPY = {
  match: {
    title: "Un choix réciproque",
    body: "Vous voulez danser ensemble : la discussion est ouverte.",
  },
  message: {
    title: "Nouveau message",
    body: "Une personne vous a écrit dans la recherche de partenaire.",
  },
  photoApproved: {
    title: "Votre photo est visible",
    body: "Votre photo de la recherche de partenaire a été acceptée.",
  },
  photoRejected: {
    title: "Votre photo n'a pas été acceptée",
    body: "Vous seul sur la photo, sans enfant ni autre personne : envoyez-en une autre.",
  },
  photoToReview: {
    title: "Photo à vérifier",
    body: "Une photo de la recherche de partenaire attend votre accord.",
  },
  reportToReview: {
    title: "Signalement à traiter",
    body: "Un profil de la recherche de partenaire a été signalé.",
  },
} as const;

type DancerCopy = "match" | "message" | "photoApproved" | "photoRejected";

export const PARTNER_SEARCH_DATA_TYPE = "PARTNER_SEARCH";

@Injectable()
export class PartnerSearchNotificationService {
  private readonly logger = new Logger(PartnerSearchNotificationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /** `matchId` opens the conversation; without it, the own profile. */
  async notifyDancer(
    userId: string,
    copy: DancerCopy,
    matchId?: string,
  ): Promise<void> {
    try {
      const { title, body } = PARTNER_SEARCH_PUSH_COPY[copy];
      await this.notifications.sendToUser(
        userId,
        NotificationType.PARTNER_SEARCH,
        title,
        body,
        { type: PARTNER_SEARCH_DATA_TYPE, ...(matchId && { matchId }) },
      );
    } catch (error) {
      this.logger.warn(
        `Partner search: notification failed: ${getErrorMessage(error)}`,
      );
    }
  }

  async notifyModerators(
    copy: "photoToReview" | "reportToReview",
  ): Promise<void> {
    try {
      const admins = await this.prisma.user.findMany({
        where: adminRecipientsWhere(),
        select: idOnlySelect,
        orderBy: adminRecipientsOrderBy,
        take: MAX_ADMINS_NOTIFIED,
      });
      const { title, body } = PARTNER_SEARCH_PUSH_COPY[copy];
      await this.notifications.sendToUsers(
        admins.map((admin) => admin.id),
        NotificationType.PARTNER_SEARCH_TO_REVIEW,
        title,
        body,
        { type: NotificationType.PARTNER_SEARCH_TO_REVIEW },
      );
    } catch (error) {
      this.logger.warn(
        `Partner search: admin notification failed: ${getErrorMessage(error)}`,
      );
    }
  }
}

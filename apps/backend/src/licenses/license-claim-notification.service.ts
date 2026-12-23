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
 * Push copy of the licence proofs (#987). Shown on a lock screen: no name, no
 * licence number, no reason.
 */
export const LICENSE_CLAIM_PUSH_COPY = {
  toReview: {
    title: "Preuve de licence à vérifier",
    body: "Une attestation de licence attend votre vérification dans le back-office.",
  },
  APPROVED: {
    title: "Licence rattachée",
    body: "Votre attestation a été acceptée : votre licence est dans l'application.",
  },
  REJECTED: {
    title: "Attestation de licence refusée",
    body: "Ouvrez l'application pour connaître le motif et envoyer une autre attestation.",
  },
  WITHDRAWN: {
    title: "Votre licence a été retirée",
    body: "Une autre personne a prouvé que cette licence est la sienne. Si c'est une erreur, envoyez votre attestation dans l'application.",
  },
} as const;

/** `data.type` of the payloads: drives the deep link on the client. */
export const LICENSE_CLAIM_TO_REVIEW_DATA_TYPE = "LICENSE_CLAIM_TO_REVIEW";
export const LICENSE_CLAIM_DECISION_DATA_TYPE = "LICENSE_CLAIM_DECISION";

/**
 * Same notification types as the licence renewals (LICENSE_RENEWAL_*): one
 * switch « licence » for the user, and no new enum value to roll out first.
 * Fire-and-forget: never rejects, a failure is only logged.
 */
@Injectable()
export class LicenseClaimNotificationService {
  private readonly logger = new Logger(LicenseClaimNotificationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async notifyToReview(): Promise<void> {
    try {
      const admins = await this.prisma.user.findMany({
        where: adminRecipientsWhere(),
        select: idOnlySelect,
        orderBy: adminRecipientsOrderBy,
        take: MAX_ADMINS_NOTIFIED,
      });
      await this.notifications.sendToUsers(
        admins.map((admin) => admin.id),
        NotificationType.LICENSE_RENEWAL_TO_REVIEW,
        LICENSE_CLAIM_PUSH_COPY.toReview.title,
        LICENSE_CLAIM_PUSH_COPY.toReview.body,
        { type: LICENSE_CLAIM_TO_REVIEW_DATA_TYPE },
      );
    } catch (error) {
      this.logger.warn(
        `Licence claim: admin notification failed: ${getErrorMessage(error)}`,
      );
    }
  }

  async notifyOutcome(
    userId: string,
    outcome: "APPROVED" | "REJECTED" | "WITHDRAWN",
  ): Promise<void> {
    try {
      const { title, body } = LICENSE_CLAIM_PUSH_COPY[outcome];
      await this.notifications.sendToUser(
        userId,
        NotificationType.LICENSE_RENEWAL_DECISION,
        title,
        body,
        { type: LICENSE_CLAIM_DECISION_DATA_TYPE },
      );
    } catch (error) {
      this.logger.warn(
        `Licence claim: decision notification failed: ${getErrorMessage(error)}`,
      );
    }
  }
}

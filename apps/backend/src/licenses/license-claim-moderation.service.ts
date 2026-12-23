import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { LicenseClaimStatus, Prisma } from "@prisma/client";
import { AdminAuditService } from "../admin/admin-audit.service";
import { PrismaService } from "../prisma/prisma.service";
import { RenewalDocumentFileCleaner } from "../storage/renewal-document-file-cleaner.service";
import {
  licenseClaimDecisionSelect,
  licenseClaimSelect,
} from "../utils/prisma-selects";
import { betaAutoLicence } from "./beta-license-placeholder";
import {
  AdminLicenseClaimDetailDto,
  ApproveLicenseClaimDto,
  RejectLicenseClaimDto,
} from "./dto/license-claim.dto";
import { type ClaimedLicence, linkClaimedLicence } from "./license-claim-link";
import { LicenseClaimModerationQueryService } from "./license-claim-moderation.query-service";
import { LicenseClaimNotificationService } from "./license-claim-notification.service";

export const LICENSE_CLAIM_DECIDED_MESSAGE =
  "Cette demande a déjà été traitée.";
export const LICENSE_CLAIM_HELD_MESSAGE =
  "Cette licence est rattachée à un autre compte : confirmez qu'elle doit lui être retirée.";

type PendingClaim = Prisma.LicenseClaimGetPayload<{
  select: typeof licenseClaimDecisionSelect;
}>;

/**
 * Staff decisions on licence proofs (#987, ADR-0027). One transaction per
 * decision: conditional claim on PENDING (409 when someone else decided), its
 * effect, the audit row. The attestation is deleted right after.
 */
@Injectable()
export class LicenseClaimModerationService {
  private readonly logger = new Logger(LicenseClaimModerationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AdminAuditService,
    private readonly query: LicenseClaimModerationQueryService,
    private readonly files: RenewalDocumentFileCleaner,
    private readonly notifications: LicenseClaimNotificationService,
  ) {}

  async approve(
    adminId: string,
    claimId: string,
    dto: ApproveLicenseClaimDto,
  ): Promise<AdminLicenseClaimDetailDto> {
    const claim = await this.findPending(claimId, adminId);
    const previousHolderId = await this.prisma.$transaction(async (tx) => {
      const licence = await this.findLicence(tx, claim.licenseNumber);
      if (licence.userId && !dto.takeOver) {
        throw new ConflictException(LICENSE_CLAIM_HELD_MESSAGE);
      }
      await this.decide(tx, claim, adminId, LicenseClaimStatus.APPROVED, null);
      await linkClaimedLicence(tx, licence, claim.userId, { reviewed: true });
      await this.audit.record(tx, {
        actorId: adminId,
        action: "LICENSE_CLAIM_APPROVE",
        targetType: "LICENSE_CLAIM",
        targetId: claimId,
        before: {
          status: LicenseClaimStatus.PENDING,
          ...(licence.userId && { holderId: licence.userId }),
        },
        after: { status: LicenseClaimStatus.APPROVED, holderId: claim.userId },
      });
      return licence.userId;
    });
    this.logger.log(`Licence claim ${claimId} approved by ${adminId}`);
    await this.dropDocument(claim);
    void this.notifications.notifyOutcome(claim.userId, "APPROVED");
    if (previousHolderId) {
      void this.notifications.notifyOutcome(previousHolderId, "WITHDRAWN");
    }
    return this.query.detailAfterDecision(claimId);
  }

  async reject(
    adminId: string,
    claimId: string,
    dto: RejectLicenseClaimDto,
  ): Promise<AdminLicenseClaimDetailDto> {
    const claim = await this.findPending(claimId, adminId);
    await this.prisma.$transaction(async (tx) => {
      await this.decide(
        tx,
        claim,
        adminId,
        LicenseClaimStatus.REJECTED,
        dto.reason,
      );
      await this.audit.record(tx, {
        actorId: adminId,
        action: "LICENSE_CLAIM_REJECT",
        targetType: "LICENSE_CLAIM",
        targetId: claimId,
        before: { status: LicenseClaimStatus.PENDING },
        after: { status: LicenseClaimStatus.REJECTED, reason: dto.reason },
      });
    });
    this.logger.log(`Licence claim ${claimId} rejected by ${adminId}`);
    await this.dropDocument(claim);
    void this.notifications.notifyOutcome(claim.userId, "REJECTED");
    return this.query.detailAfterDecision(claimId);
  }

  /**
   * Conditional on the very submission the staff member examined
   * (`submittedAt`): a claim decided, or sent again since, is not touched.
   */
  private async decide(
    tx: Prisma.TransactionClient,
    claim: PendingClaim,
    adminId: string,
    status: LicenseClaimStatus,
    rejectionReason: string | null,
  ): Promise<void> {
    const { count } = await tx.licenseClaim.updateMany({
      where: {
        id: claim.id,
        status: LicenseClaimStatus.PENDING,
        submittedAt: claim.submittedAt,
      },
      data: {
        status,
        rejectionReason,
        reviewedById: adminId,
        reviewedAt: new Date(),
      },
    });
    if (count === 0) throw new ConflictException(LICENSE_CLAIM_DECIDED_MESSAGE);
  }

  /** A file that resists stays referenced: the retention pass retries it. */
  private async dropDocument(claim: PendingClaim): Promise<void> {
    if (!claim.documentPath) return;
    const deleted = await this.files.deleteFiles(
      [claim.documentPath],
      "license-claim",
    );
    if (!deleted.has(claim.documentPath)) return;
    await this.prisma.licenseClaim.updateMany({
      where: { id: claim.id, documentPath: claim.documentPath },
      data: { documentPath: null },
    });
  }

  private async findPending(
    claimId: string,
    adminId: string,
  ): Promise<PendingClaim> {
    const claim = await this.prisma.licenseClaim.findUnique({
      where: { id: claimId },
      select: licenseClaimDecisionSelect,
    });
    if (!claim) throw new NotFoundException("Demande non trouvée");
    if (claim.userId === adminId) {
      throw new ForbiddenException(
        "Vous ne pouvez pas trancher votre propre demande : un autre administrateur doit la traiter.",
      );
    }
    if (claim.status !== LicenseClaimStatus.PENDING) {
      throw new ConflictException(LICENSE_CLAIM_DECIDED_MESSAGE);
    }
    return claim;
  }

  private async findLicence(
    tx: Prisma.TransactionClient,
    number: string,
  ): Promise<ClaimedLicence> {
    const licence = await tx.license.findUnique({
      where: { number },
      select: licenseClaimSelect,
    });
    if (licence) return licence;
    if (this.config.get<string>("BETA_AUTO_LICENSE") === "true") {
      return { id: null, userId: null, ...betaAutoLicence(number) };
    }
    throw new ConflictException(
      "Cette licence n'existe plus : la demande ne peut pas être acceptée.",
    );
  }
}

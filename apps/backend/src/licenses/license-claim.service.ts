import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { LicenseClaimStatus } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { BlobStorageService } from "../storage/blob-storage.service";
import { RenewalDocumentFileCleaner } from "../storage/renewal-document-file-cleaner.service";
import { OcrService } from "../utils/ocr.service";
import {
  licenseClaimantSelect,
  licenseClaimDocumentSelect,
  licenseClaimMineSelect,
  licenseClaimSelect,
  licenseIdHolderSelect,
} from "../utils/prisma-selects";
import { betaAutoLicence } from "./beta-license-placeholder";
import {
  LicenseClaimDto,
  LicenseClaimRejectionReason,
} from "./dto/license-claim.dto";
import {
  type ClaimedLicence,
  LICENSE_CLAIM_ALREADY_LICENSED_MESSAGE,
  linkClaimedLicence,
} from "./license-claim-link";
import { LicenseClaimNotificationService } from "./license-claim-notification.service";
import { isLicenseExpired } from "./license-expiry";
import { isReleasedLicence } from "./license-release";

export const LICENSE_CLAIM_PENDING_MESSAGE =
  "Votre attestation est déjà en cours de vérification.";

/**
 * Proof that a licence belongs to an account (#987, ADR-0027), licensee side.
 *
 * The attestation is read once: when it carries the number AND the name of the
 * account, and no account ever held the licence, the licence is linked at once
 * and the file is never stored. In every other case (doubt, licence already
 * held or released) a person decides, and the file is kept until then.
 */
@Injectable()
export class LicenseClaimService {
  private readonly logger = new Logger(LicenseClaimService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly ocr: OcrService,
    private readonly blobStorage: BlobStorageService,
    private readonly files: RenewalDocumentFileCleaner,
    private readonly notifications: LicenseClaimNotificationService,
  ) {}

  async getMine(userId: string): Promise<LicenseClaimDto> {
    const [license, claim] = await Promise.all([
      this.prisma.license.findUnique({
        where: { userId },
        select: licenseIdHolderSelect,
      }),
      this.prisma.licenseClaim.findUnique({
        where: { userId },
        select: licenseClaimMineSelect,
      }),
    ]);
    return {
      hasLicense: license !== null,
      status: claim?.status ?? null,
      licenseNumber: claim?.licenseNumber ?? null,
      submittedAt: claim?.submittedAt ?? null,
      reviewedAt: claim?.reviewedAt ?? null,
      rejectionReason: (claim?.rejectionReason ??
        null) as LicenseClaimRejectionReason | null,
    };
  }

  async submitProof(
    userId: string,
    licenseNumber: string,
    file: Buffer,
    blobName: string,
  ): Promise<LicenseClaimDto> {
    const number = licenseNumber.trim();
    const [claimant, previous] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: licenseClaimantSelect,
      }),
      this.prisma.licenseClaim.findUnique({
        where: { userId },
        select: licenseClaimMineSelect,
      }),
    ]);
    if (claimant.license) {
      throw new ConflictException(LICENSE_CLAIM_ALREADY_LICENSED_MESSAGE);
    }
    if (previous?.status === LicenseClaimStatus.PENDING) {
      throw new ConflictException(LICENSE_CLAIM_PENDING_MESSAGE);
    }
    const licence = await this.findLicence(number);
    if (isLicenseExpired(licence.validUntil)) {
      throw new BadRequestException(
        "Cette licence a expiré. Contactez votre club pour le renouvellement.",
      );
    }

    const match = await this.ocr.matchLicenseProof(file, {
      licenseNumber: number,
      firstName: claimant.firstName,
      lastName: claimant.lastName,
    });
    const neverHeld =
      licence.userId === null &&
      !(await isReleasedLicence(this.prisma, this.config, licence));

    if (match.numberMatches && match.nameMatches && neverHeld) {
      await this.linkAutomatically(userId, licence);
    } else {
      await this.sendToReview(userId, number, match, file, blobName);
      void this.notifications.notifyToReview();
    }
    return this.getMine(userId);
  }

  private async linkAutomatically(
    userId: string,
    licence: ClaimedLicence,
  ): Promise<void> {
    const now = new Date();
    const decision = {
      licenseNumber: licence.number,
      status: LicenseClaimStatus.APPROVED,
      numberMatches: true,
      nameMatches: true,
      submittedAt: now,
      reviewedAt: now,
      reviewedById: null,
      decidedAutomatically: true,
      rejectionReason: null,
    };
    await this.prisma.$transaction(async (tx) => {
      await linkClaimedLicence(tx, licence, userId, { reviewed: false });
      await tx.licenseClaim.upsert({
        where: { userId },
        create: { userId, ...decision },
        update: decision,
        select: licenseClaimDocumentSelect,
      });
    });
    this.logger.log({ userId }, "Licence linked on an automatic proof");
  }

  private async sendToReview(
    userId: string,
    licenseNumber: string,
    match: { numberMatches: boolean; nameMatches: boolean },
    file: Buffer,
    blobName: string,
  ): Promise<void> {
    // No storage configured (tests, local dev): the request goes on without
    // its file, and never points to one that does not exist.
    const documentPath = this.blobStorage.isEnabled() ? blobName : null;
    if (documentPath) {
      await this.blobStorage.uploadBuffer(
        file,
        documentPath,
        this.blobStorage.getUploadsContainer(),
      );
    }
    const request = {
      licenseNumber,
      status: LicenseClaimStatus.PENDING,
      documentPath,
      numberMatches: match.numberMatches,
      nameMatches: match.nameMatches,
      submittedAt: new Date(),
      reviewedAt: null,
      reviewedById: null,
      decidedAutomatically: false,
      rejectionReason: null,
    };
    let replaced: string | null;
    try {
      replaced = await this.prisma.$transaction(async (tx) => {
        // Two uploads at once: the row lock lets one through, the other sees
        // it PENDING and is refused.
        await tx.licenseClaim.createMany({
          data: [{ userId, licenseNumber }],
          skipDuplicates: true,
        });
        const [current] = await tx.$queryRaw<
          { status: LicenseClaimStatus; documentPath: string | null }[]
        >`SELECT "status", "documentPath" FROM "LicenseClaim" WHERE "userId" = ${userId} FOR UPDATE`;
        if (current.status === LicenseClaimStatus.PENDING) {
          throw new ConflictException(LICENSE_CLAIM_PENDING_MESSAGE);
        }
        await tx.licenseClaim.update({
          where: { userId },
          data: request,
          select: licenseClaimDocumentSelect,
        });
        return current.documentPath;
      });
    } catch (error) {
      if (documentPath) {
        await this.files.deleteFiles([documentPath], "upload-rollback");
      }
      throw error;
    }
    if (replaced) await this.files.deleteFiles([replaced], "document-replaced");
  }

  /** The licence, or the one to create under BETA_AUTO_LICENSE (staging). */
  private async findLicence(
    number: string,
  ): Promise<ClaimedLicence & { releasedAt: Date | null }> {
    const licence = await this.prisma.license.findUnique({
      where: { number },
      select: licenseClaimSelect,
    });
    if (licence) return licence;
    if (this.config.get<string>("BETA_AUTO_LICENSE") === "true") {
      return {
        id: null,
        userId: null,
        releasedAt: null,
        ...betaAutoLicence(number),
      };
    }
    throw new NotFoundException(
      "Aucune licence trouvée avec ce numéro. Vérifiez votre numéro de licence FFD.",
    );
  }
}

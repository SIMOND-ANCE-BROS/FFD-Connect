import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { LicenseClaimStatus } from "@prisma/client";
import * as Sentry from "@sentry/nestjs";
import { PrismaService } from "../prisma/prisma.service";
import { BlobStorageService } from "../storage/blob-storage.service";
import { RenewalDocumentFileCleaner } from "../storage/renewal-document-file-cleaner.service";
import { getErrorMessage } from "../utils/error.utils";
import { licenseClaimDocumentSelect } from "../utils/prisma-selects";

/** An attestation nobody examined is erased this long after its deposit. */
export const LICENSE_CLAIM_DOCUMENT_RETENTION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Small: the deletes share the `azure-blob` breaker with the music. */
const PURGE_BATCH_SIZE = 25;

/**
 * Erases the licence attestations that must be gone (#987, ADR-0027): those of
 * a decided request whose deletion failed, and those nobody examined within 90
 * days (the request then goes back to « attestation à déposer »).
 *
 * In-process, at boot and every hour while the app is awake, like the
 * health-data purge: no request, so nothing wakes the scale-to-zero app.
 */
@Injectable()
export class LicenseClaimRetentionService implements OnModuleInit {
  private readonly logger = new Logger(LicenseClaimRetentionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly files: RenewalDocumentFileCleaner,
    private readonly blobStorage: BlobStorageService,
  ) {}

  onModuleInit(): void {
    void this.runPass();
  }

  @Cron(CronExpression.EVERY_HOUR)
  async runPass(): Promise<void> {
    try {
      const purged = await this.purge();
      if (purged > 0) {
        this.logger.log(`Licence attestations erased: ${purged}`);
      }
    } catch (error) {
      const message = getErrorMessage(error);
      this.logger.error(`Licence attestation purge failed: ${message}`);
      Sentry.captureMessage("Licence attestation purge failed", {
        level: "error",
        tags: { rgpd: "retention-purge-failed" },
        extra: { error: message },
      });
    }
  }

  async purge(now = new Date()): Promise<number> {
    if (!this.blobStorage.isEnabled()) return 0;
    const limit = new Date(
      now.getTime() - LICENSE_CLAIM_DOCUMENT_RETENTION_DAYS * DAY_MS,
    );
    const due = await this.prisma.licenseClaim.findMany({
      where: {
        documentPath: { not: null },
        OR: [
          { status: { not: LicenseClaimStatus.PENDING } },
          { submittedAt: { lte: limit } },
        ],
      },
      orderBy: { submittedAt: "asc" },
      take: PURGE_BATCH_SIZE,
      select: licenseClaimDocumentSelect,
    });
    const paths = due.flatMap((claim) => claim.documentPath ?? []);
    const deleted = await this.files.deleteFiles(paths, "license-claim");
    const gone = due.filter(
      (claim) => claim.documentPath && deleted.has(claim.documentPath),
    );
    for (const claim of gone) {
      await this.prisma.$transaction([
        this.prisma.licenseClaim.updateMany({
          where: {
            id: claim.id,
            documentPath: claim.documentPath,
            status: LicenseClaimStatus.PENDING,
          },
          data: { status: LicenseClaimStatus.AWAITING_PROOF },
        }),
        this.prisma.licenseClaim.updateMany({
          where: { id: claim.id, documentPath: claim.documentPath },
          data: { documentPath: null },
        }),
      ]);
    }
    return gone.length;
  }
}

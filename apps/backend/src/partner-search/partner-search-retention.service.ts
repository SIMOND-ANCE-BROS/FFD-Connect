import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import {
  PartnerSearchPhotoStatus,
  PartnerSearchReportStatus,
} from "@prisma/client";
import * as Sentry from "@sentry/nestjs";
import { PrismaService } from "../prisma/prisma.service";
import { BlobStorageService } from "../storage/blob-storage.service";
import { RenewalDocumentFileCleaner } from "../storage/renewal-document-file-cleaner.service";
import { getErrorMessage } from "../utils/error.utils";
import { partnerSearchPhotoFileSelect } from "../utils/prisma-selects";
import {
  PARTNER_SEARCH_CLOSED_RETENTION_DAYS,
  PARTNER_SEARCH_CONVERSATION_RETENTION_DAYS,
  PARTNER_SEARCH_PASS_DAYS,
  PARTNER_SEARCH_REJECTED_PHOTO_DAYS,
  PARTNER_SEARCH_REPORT_RETENTION_DAYS,
} from "./partner-search.constants";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Small: the deletes share the `azure-blob` breaker with the music. */
const PHOTO_BATCH_SIZE = 25;

/**
 * Erases what the privacy policy says is erased (#8). In-process, at boot and
 * every hour while the app is awake: no request, so nothing wakes the
 * scale-to-zero app.
 */
@Injectable()
export class PartnerSearchRetentionService implements OnModuleInit {
  private readonly logger = new Logger(PartnerSearchRetentionService.name);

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
      await this.purge();
    } catch (error) {
      const message = getErrorMessage(error);
      this.logger.error(`Partner search purge failed: ${message}`);
      Sentry.captureMessage("Partner search purge failed", {
        level: "error",
        tags: { rgpd: "retention-purge-failed" },
        extra: { error: message },
      });
    }
  }

  async purge(now = new Date()): Promise<void> {
    const ago = (days: number) => new Date(now.getTime() - days * DAY_MS);
    await this.prisma.partnerSearchMatch.deleteMany({
      where: {
        OR: [
          {
            lastActivityAt: {
              lt: ago(PARTNER_SEARCH_CONVERSATION_RETENTION_DAYS),
            },
          },
          { closedAt: { lt: ago(PARTNER_SEARCH_CLOSED_RETENTION_DAYS) } },
        ],
      },
    });
    // Past this delay a pass changes nothing: the profile comes back anyway.
    await this.prisma.partnerSearchChoice.deleteMany({
      where: { liked: false, createdAt: { lt: ago(PARTNER_SEARCH_PASS_DAYS) } },
    });
    await this.prisma.partnerSearchReport.deleteMany({
      where: {
        status: { not: PartnerSearchReportStatus.OPEN },
        reviewedAt: { lt: ago(PARTNER_SEARCH_REPORT_RETENTION_DAYS) },
      },
    });
    await this.eraseRejectedFiles();
    await this.prisma.partnerSearchPhoto.deleteMany({
      where: {
        status: PartnerSearchPhotoStatus.REJECTED,
        filePath: null,
        reviewedAt: { lt: ago(PARTNER_SEARCH_REJECTED_PHOTO_DAYS) },
      },
    });
  }

  /** Files whose deletion failed at the time of the decision. */
  private async eraseRejectedFiles(): Promise<void> {
    if (!this.blobStorage.isEnabled()) return;
    const due = await this.prisma.partnerSearchPhoto.findMany({
      where: {
        status: PartnerSearchPhotoStatus.REJECTED,
        filePath: { not: null },
      },
      select: partnerSearchPhotoFileSelect,
      take: PHOTO_BATCH_SIZE,
    });
    const gone = await this.files.deleteFiles(
      due.flatMap((photo) => photo.filePath ?? []),
      "partner-photo",
    );
    if (gone.size === 0) return;
    await this.prisma.partnerSearchPhoto.updateMany({
      where: { filePath: { in: [...gone] } },
      data: { filePath: null },
    });
  }
}

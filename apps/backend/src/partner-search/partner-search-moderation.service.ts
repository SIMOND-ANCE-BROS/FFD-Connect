import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import {
  PartnerSearchPhotoStatus,
  PartnerSearchReportStatus,
  Prisma,
} from "@prisma/client";
import { AdminAuditService } from "../admin/admin-audit.service";
import { CircuitBreakerService } from "../common/circuit-breaker/circuit-breaker.service";
import { createPaginatedResponse } from "../common/utils/pagination.util";
import { PrismaService } from "../prisma/prisma.service";
import { BlobStorageService } from "../storage/blob-storage.service";
import {
  openStoredDocument,
  type StoredDocumentFile,
} from "../storage/open-stored-document";
import { RenewalDocumentFileCleaner } from "../storage/renewal-document-file-cleaner.service";
import {
  partnerSearchPhotoFileSelect,
  partnerSearchPhotoReviewSelect,
  partnerSearchReportDetailSelect,
  partnerSearchReportListSelect,
} from "../utils/prisma-selects";
import {
  type AdminPartnerPhotosPageDto,
  type AdminPartnerReportDetailDto,
  type AdminPartnerReportDto,
  type AdminPartnerReportsPageDto,
  type ListPartnerReportsQueryDto,
  PARTNER_MODERATION_PAGE_DEFAULT,
  type PartnerModerationPageQueryDto,
} from "./dto/partner-search-moderation.dto";
import { PartnerSearchNotificationService } from "./partner-search-notification.service";
import type { ReportedMessage } from "./partner-search-safety.service";

type ReportRow = Prisma.PartnerSearchReportGetPayload<{
  select: typeof partnerSearchReportListSelect;
}>;

const PHOTO_DECIDED = "Cette photo a déjà été traitée.";
const REPORT_DECIDED = "Ce signalement a déjà été traité.";

const toReportItem = ({
  id,
  reason,
  status,
  createdAt,
  reviewedAt,
  reported: { partnerSearchSuspension, ...reported },
}: ReportRow): AdminPartnerReportDto => ({
  id,
  reason,
  status,
  createdAt,
  reviewedAt,
  reported: {
    id: reported.id,
    firstName: reported.firstName,
    lastName: reported.lastName,
  },
  suspended: partnerSearchSuspension !== null,
});

/**
 * Staff side of the partner search (#8): no photo is visible before a yes, and
 * a report is decided by a person. Opening a photo or a report is audited
 * BEFORE anything is returned; conversations themselves are never readable.
 */
@Injectable()
export class PartnerSearchModerationService {
  private readonly logger = new Logger(PartnerSearchModerationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
    private readonly blobStorage: BlobStorageService,
    private readonly circuitBreaker: CircuitBreakerService,
    private readonly files: RenewalDocumentFileCleaner,
    private readonly notifications: PartnerSearchNotificationService,
  ) {}

  /** Photos waiting for a decision, oldest first. */
  async listPhotos(
    query: PartnerModerationPageQueryDto,
  ): Promise<AdminPartnerPhotosPageDto> {
    const skip = query.skip ?? 0;
    const take = query.take ?? PARTNER_MODERATION_PAGE_DEFAULT;
    const where = { status: PartnerSearchPhotoStatus.PENDING };
    const [total, rows] = await Promise.all([
      this.prisma.partnerSearchPhoto.count({ where }),
      this.prisma.partnerSearchPhoto.findMany({
        where,
        select: partnerSearchPhotoReviewSelect,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        skip,
        take,
      }),
    ]);
    return createPaginatedResponse(
      rows.map(({ id, createdAt, profile }) => ({
        id,
        createdAt,
        user: profile.user,
      })),
      total,
      skip,
      take,
    );
  }

  /** Any photo still stored: one to decide, or one of a reported profile. */
  async openPhoto(
    adminId: string,
    photoId: string,
  ): Promise<StoredDocumentFile> {
    const photo = await this.findPhoto(photoId);
    if (!photo.filePath) throw new NotFoundException("Fichier indisponible");
    await this.audit.recordOp({
      actorId: adminId,
      action: "PARTNER_PHOTO_VIEW",
      targetType: "PARTNER_PHOTO",
      targetId: photoId,
    });
    return openStoredDocument(
      {
        blobStorage: this.blobStorage,
        circuitBreaker: this.circuitBreaker,
        logger: this.logger,
      },
      photo.filePath,
    );
  }

  async approvePhoto(adminId: string, photoId: string): Promise<void> {
    const photo = await this.findPhoto(photoId);
    await this.decidePhoto(
      adminId,
      photoId,
      [PartnerSearchPhotoStatus.PENDING],
      PartnerSearchPhotoStatus.APPROVED,
    );
    void this.notifications.notifyDancer(photo.profile.userId, "photoApproved");
  }

  /** Also withdraws an approved photo, after a report. */
  async rejectPhoto(adminId: string, photoId: string): Promise<void> {
    const photo = await this.findPhoto(photoId);
    await this.decidePhoto(
      adminId,
      photoId,
      [PartnerSearchPhotoStatus.PENDING, PartnerSearchPhotoStatus.APPROVED],
      PartnerSearchPhotoStatus.REJECTED,
    );
    if (photo.filePath) {
      const gone = await this.files.deleteFiles(
        [photo.filePath],
        "partner-photo",
      );
      // A file that resists stays referenced: the retention pass retries it.
      if (gone.has(photo.filePath)) {
        await this.prisma.partnerSearchPhoto.updateMany({
          where: { id: photoId },
          data: { filePath: null },
        });
      }
    }
    void this.notifications.notifyDancer(photo.profile.userId, "photoRejected");
  }

  /** Open reports oldest first, decided ones newest first. */
  async listReports(
    query: ListPartnerReportsQueryDto,
  ): Promise<AdminPartnerReportsPageDto> {
    const skip = query.skip ?? 0;
    const take = query.take ?? PARTNER_MODERATION_PAGE_DEFAULT;
    const status = query.status ?? PartnerSearchReportStatus.OPEN;
    const open = status === PartnerSearchReportStatus.OPEN;
    const [total, rows] = await Promise.all([
      this.prisma.partnerSearchReport.count({ where: { status } }),
      this.prisma.partnerSearchReport.findMany({
        where: { status },
        select: partnerSearchReportListSelect,
        orderBy: [
          open
            ? { createdAt: "asc" }
            : { reviewedAt: { sort: "desc", nulls: "last" } },
          { id: "asc" },
        ],
        skip,
        take,
      }),
    ]);
    return createPaginatedResponse(rows.map(toReportItem), total, skip, take);
  }

  async report(
    adminId: string,
    reportId: string,
  ): Promise<AdminPartnerReportDetailDto> {
    const row = await this.prisma.partnerSearchReport.findUnique({
      where: { id: reportId },
      select: partnerSearchReportDetailSelect,
    });
    if (!row) throw new NotFoundException("Signalement introuvable");
    await this.audit.recordOp({
      actorId: adminId,
      action: "PARTNER_REPORT_VIEW",
      targetType: "PARTNER_REPORT",
      targetId: reportId,
    });
    const profile = row.reported.partnerSearchProfile;
    return {
      ...toReportItem(row),
      comment: row.comment,
      reporter: row.reporter,
      messages: (row.messages ?? []) as unknown as ReportedMessage[],
      about: profile?.about ?? null,
      photoIds: profile?.photos.map((photo) => photo.id) ?? [],
    };
  }

  /** Nothing wrong: the profile stays as it is. */
  async dismissReport(adminId: string, reportId: string): Promise<void> {
    await this.decideReport(
      adminId,
      reportId,
      PartnerSearchReportStatus.DISMISSED,
    );
  }

  /** The reported account loses the access, at once and everywhere. */
  async suspend(adminId: string, reportId: string): Promise<void> {
    await this.decideReport(
      adminId,
      reportId,
      PartnerSearchReportStatus.SUSPENDED,
    );
  }

  /** Gives the access back, from the report that removed it. */
  async liftSuspension(adminId: string, reportId: string): Promise<void> {
    const { reportedId } = await this.findReport(adminId, reportId);
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.partnerSearchSuspension.deleteMany({
        where: { userId: reportedId },
      });
      if (count === 0) {
        throw new ConflictException("Ce compte n'est pas suspendu.");
      }
      await this.audit.record(tx, {
        actorId: adminId,
        action: "PARTNER_SUSPENSION_LIFT",
        targetType: "PARTNER_REPORT",
        targetId: reportId,
        before: { suspended: true },
        after: { suspended: false },
      });
    });
  }

  private async decidePhoto(
    adminId: string,
    photoId: string,
    from: PartnerSearchPhotoStatus[],
    status: "APPROVED" | "REJECTED",
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.partnerSearchPhoto.updateMany({
        where: { id: photoId, status: { in: from } },
        data: { status, reviewedAt: new Date() },
      });
      if (count === 0) throw new ConflictException(PHOTO_DECIDED);
      await this.audit.record(tx, {
        actorId: adminId,
        action:
          status === PartnerSearchPhotoStatus.APPROVED
            ? "PARTNER_PHOTO_APPROVE"
            : "PARTNER_PHOTO_REJECT",
        targetType: "PARTNER_PHOTO",
        targetId: photoId,
        after: { status },
      });
    });
  }

  private async decideReport(
    adminId: string,
    reportId: string,
    status: "DISMISSED" | "SUSPENDED",
  ): Promise<void> {
    const { reportedId } = await this.findReport(adminId, reportId);
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.partnerSearchReport.updateMany({
        where: { id: reportId, status: PartnerSearchReportStatus.OPEN },
        data: { status, reviewedAt: new Date() },
      });
      if (count === 0) throw new ConflictException(REPORT_DECIDED);
      if (status === PartnerSearchReportStatus.SUSPENDED) {
        await tx.partnerSearchSuspension.createMany({
          data: [{ userId: reportedId }],
          skipDuplicates: true,
        });
      }
      await this.audit.record(tx, {
        actorId: adminId,
        action:
          status === PartnerSearchReportStatus.SUSPENDED
            ? "PARTNER_REPORT_SUSPEND"
            : "PARTNER_REPORT_DISMISS",
        targetType: "PARTNER_REPORT",
        targetId: reportId,
        before: { status: PartnerSearchReportStatus.OPEN },
        after: { status },
      });
    });
  }

  private async findPhoto(photoId: string) {
    const photo = await this.prisma.partnerSearchPhoto.findUnique({
      where: { id: photoId },
      select: partnerSearchPhotoFileSelect,
    });
    if (!photo) throw new NotFoundException("Photo introuvable");
    return photo;
  }

  private async findReport(
    adminId: string,
    reportId: string,
  ): Promise<{ reportedId: string }> {
    const report = await this.prisma.partnerSearchReport.findUnique({
      where: { id: reportId },
      select: { reportedId: true },
    });
    if (!report) throw new NotFoundException("Signalement introuvable");
    if (report.reportedId === adminId) {
      throw new ForbiddenException(
        "Vous ne pouvez pas trancher un signalement qui vous vise.",
      );
    }
    return report;
  }
}

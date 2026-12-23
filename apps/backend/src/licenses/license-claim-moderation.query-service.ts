import {
  GoneException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { LicenseClaimStatus, Prisma } from "@prisma/client";
import { AdminAuditService } from "../admin/admin-audit.service";
import { CircuitBreakerService } from "../common/circuit-breaker/circuit-breaker.service";
import { createPaginatedResponse } from "../common/utils/pagination.util";
import { PrismaService } from "../prisma/prisma.service";
import { BlobStorageService } from "../storage/blob-storage.service";
import {
  openStoredDocument,
  type StoredDocumentFile,
} from "../storage/open-stored-document";
import {
  licenseClaimAdminDetailSelect,
  licenseClaimAdminListSelect,
  licenseClaimTargetSelect,
} from "../utils/prisma-selects";
import {
  AdminLicenseClaimDetailDto,
  AdminLicenseClaimsPageDto,
  LICENSE_CLAIM_PAGE_DEFAULT,
  LicenseClaimRejectionReason,
  LicenseClaimTargetDto,
  ListLicenseClaimsQueryDto,
} from "./dto/license-claim.dto";
import { isReleasedLicence } from "./license-release";

type ListRow = Prisma.LicenseClaimGetPayload<{
  select: typeof licenseClaimAdminListSelect;
}>;
type DetailRow = Prisma.LicenseClaimGetPayload<{
  select: typeof licenseClaimAdminDetailSelect;
}>;

const toListItem = (row: ListRow) => ({
  ...row,
  rejectionReason: row.rejectionReason as LicenseClaimRejectionReason | null,
});

/**
 * Staff queue of the licence proofs (#987, ADR-0027): reads. Opening a request
 * or its attestation is audited BEFORE anything is returned.
 */
@Injectable()
export class LicenseClaimModerationQueryService {
  private readonly logger = new Logger(LicenseClaimModerationQueryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AdminAuditService,
    private readonly blobStorage: BlobStorageService,
    private readonly circuitBreaker: CircuitBreakerService,
  ) {}

  /** Oldest submission first; PENDING unless another status is asked. */
  async list(
    query: ListLicenseClaimsQueryDto,
  ): Promise<AdminLicenseClaimsPageDto> {
    const skip = query.skip ?? 0;
    const take = query.take ?? LICENSE_CLAIM_PAGE_DEFAULT;
    const status = query.status ?? LicenseClaimStatus.PENDING;
    const [total, rows] = await Promise.all([
      this.prisma.licenseClaim.count({ where: { status } }),
      this.prisma.licenseClaim.findMany({
        where: { status },
        orderBy: [
          status === LicenseClaimStatus.PENDING
            ? { submittedAt: "asc" }
            : { reviewedAt: { sort: "desc", nulls: "last" } },
          { id: "asc" },
        ],
        skip,
        take,
        select: licenseClaimAdminListSelect,
      }),
    ]);
    return createPaginatedResponse(rows.map(toListItem), total, skip, take);
  }

  async detail(
    adminId: string,
    claimId: string,
  ): Promise<AdminLicenseClaimDetailDto> {
    const row = await this.findRow(claimId);
    await this.audit.recordOp({
      actorId: adminId,
      action: "LICENSE_CLAIM_VIEW",
      targetType: "LICENSE_CLAIM",
      targetId: claimId,
    });
    return this.toDetail(row);
  }

  /** Detail returned by a decision (already audited as the decision). */
  async detailAfterDecision(
    claimId: string,
  ): Promise<AdminLicenseClaimDetailDto> {
    return this.toDetail(await this.findRow(claimId));
  }

  /** The attestation, only while a decision is awaited (410 afterwards). */
  async openDocument(
    adminId: string,
    claimId: string,
  ): Promise<StoredDocumentFile> {
    const row = await this.findRow(claimId);
    if (row.status !== LicenseClaimStatus.PENDING) {
      throw new GoneException(
        "La demande a été traitée : l'attestation n'est plus consultable.",
      );
    }
    if (!row.documentPath || !this.blobStorage.isEnabled()) {
      throw new NotFoundException("Fichier indisponible");
    }
    await this.audit.recordOp({
      actorId: adminId,
      action: "LICENSE_CLAIM_DOCUMENT_VIEW",
      targetType: "LICENSE_CLAIM",
      targetId: claimId,
    });
    return openStoredDocument(
      {
        blobStorage: this.blobStorage,
        circuitBreaker: this.circuitBreaker,
        logger: this.logger,
      },
      row.documentPath,
    );
  }

  private async findRow(claimId: string): Promise<DetailRow> {
    const row = await this.prisma.licenseClaim.findUnique({
      where: { id: claimId },
      select: licenseClaimAdminDetailSelect,
    });
    if (!row) throw new NotFoundException("Demande non trouvée");
    return row;
  }

  private async toDetail({
    documentPath,
    ...row
  }: DetailRow): Promise<AdminLicenseClaimDetailDto> {
    const pending = row.status === LicenseClaimStatus.PENDING;
    return {
      ...toListItem(row),
      hasDocument: pending && documentPath !== null,
      licence: pending ? await this.targetOf(row.licenseNumber) : null,
    };
  }

  private async targetOf(number: string): Promise<LicenseClaimTargetDto> {
    const licence = await this.prisma.license.findUnique({
      where: { number },
      select: licenseClaimTargetSelect,
    });
    if (!licence) {
      return {
        state: "UNKNOWN",
        validUntil: null,
        clubName: null,
        holder: null,
      };
    }
    const released =
      !licence.user &&
      (await isReleasedLicence(this.prisma, this.config, licence));
    return {
      state: licence.user ? "HELD" : released ? "RELEASED" : "FREE",
      validUntil: licence.validUntil,
      clubName: licence.clubName,
      holder: licence.user,
    };
  }
}

import { Module } from "@nestjs/common";
import { AdminAuditModule } from "../admin/admin-audit.module";
import { ParentalConsentModule } from "../parental-consent/parental-consent.module";
import { HealthDataAccessModule } from "../health-data-access/health-data-access.module";
import { PrismaModule } from "../prisma/prisma.module";
import { LicenseQrModule } from "./qr/license-qr.module";
import { AppleWalletModule } from "./wallet/apple-wallet.module";
import { GoogleWalletModule } from "./wallet/google-wallet.module";
import { OcrService } from "../utils/ocr.service";
import { HealthDataRetentionService } from "./health-data-retention.service";
import { AdminLicenseRenewalsController } from "./admin-license-renewals.controller";
import { AdminLicenseClaimsController } from "./admin-license-claims.controller";
import { LicenseClaimController } from "./license-claim.controller";
import { LicenseClaimModerationQueryService } from "./license-claim-moderation.query-service";
import { LicenseClaimModerationService } from "./license-claim-moderation.service";
import { LicenseClaimNotificationService } from "./license-claim-notification.service";
import { LicenseClaimRetentionService } from "./license-claim-retention.service";
import { LicenseClaimService } from "./license-claim.service";
import { LicenseRenewalModerationQueryService } from "./license-renewal-moderation.query-service";
import { LicenseRenewalModerationService } from "./license-renewal-moderation.service";
import { LicenseRenewalNotificationService } from "./license-renewal-notification.service";
import { LicenseRenewalService } from "./license-renewal.service";
import { EntryQrController } from "./entry-qr.controller";
import { EntryQrQueryService } from "./entry-qr.query-service";
import { LicensesController } from "./licenses.controller";
import { LicensesService } from "./licenses.service";

@Module({
  imports: [
    PrismaModule,
    LicenseQrModule,
    AppleWalletModule,
    GoogleWalletModule,
    AdminAuditModule,
    ParentalConsentModule,
    HealthDataAccessModule,
  ],
  controllers: [
    LicensesController,
    LicenseClaimController,
    AdminLicenseRenewalsController,
    AdminLicenseClaimsController,
    EntryQrController,
  ],
  providers: [
    LicensesService,
    EntryQrQueryService,
    LicenseRenewalService,
    LicenseRenewalModerationService,
    LicenseRenewalModerationQueryService,
    LicenseRenewalNotificationService,
    LicenseClaimService,
    LicenseClaimModerationService,
    LicenseClaimModerationQueryService,
    LicenseClaimNotificationService,
    LicenseClaimRetentionService,
    OcrService,
    HealthDataRetentionService,
  ],
  exports: [LicensesService, LicenseRenewalService, HealthDataRetentionService],
})
export class LicensesModule {}

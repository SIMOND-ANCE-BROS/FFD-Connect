import { Module } from "@nestjs/common";
import { AdminAuditModule } from "../admin/admin-audit.module";
import { AdminPartnerSearchController } from "./admin-partner-search.controller";
import { PartnerSearchAccessService } from "./partner-search-access.service";
import { PartnerSearchConversationService } from "./partner-search-conversation.service";
import { PartnerSearchDiscoveryService } from "./partner-search-discovery.service";
import { PartnerSearchModerationService } from "./partner-search-moderation.service";
import { PartnerSearchNotificationService } from "./partner-search-notification.service";
import { PartnerSearchProfileService } from "./partner-search-profile.service";
import { PartnerSearchRetentionService } from "./partner-search-retention.service";
import { PartnerSearchSafetyService } from "./partner-search-safety.service";
import { PartnerSearchController } from "./partner-search.controller";

/** Partner search between adult licensees (#8). */
@Module({
  imports: [AdminAuditModule],
  controllers: [PartnerSearchController, AdminPartnerSearchController],
  providers: [
    PartnerSearchAccessService,
    PartnerSearchProfileService,
    PartnerSearchDiscoveryService,
    PartnerSearchConversationService,
    PartnerSearchSafetyService,
    PartnerSearchNotificationService,
    PartnerSearchModerationService,
    PartnerSearchRetentionService,
  ],
})
export class PartnerSearchModule {}

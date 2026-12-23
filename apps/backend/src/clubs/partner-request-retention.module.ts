import { Module } from "@nestjs/common";
import { PartnerRequestRetentionService } from "./partner-request-retention.service";

/**
 * The purge of the couple requests on its own (#1135), so that AuthModule's
 * hourly cleanup pass can run it without importing ClubsModule.
 * PrismaModule is global.
 */
@Module({
  providers: [PartnerRequestRetentionService],
  exports: [PartnerRequestRetentionService],
})
export class PartnerRequestRetentionModule {}

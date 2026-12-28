import { HttpModule } from "@nestjs/axios";
import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtModule } from "@nestjs/jwt";
import { AdminAuditModule } from "../admin/admin-audit.module";
import { ClubsModule } from "../clubs/clubs.module";
import { LicenseQrModule } from "../licenses/qr/license-qr.module";
import { RedisModule } from "../redis/redis.module";
import { AdminCompetitionsController } from "./admin-competitions.controller";
import { AdminTopTurnierController } from "./admin-topturnier.controller";
import { CompetitionsController } from "./competitions.controller";
import { FederationChangeService } from "./federation-link/federation-change.service";
import { FederationEntriesService } from "./federation-link/federation-entries.service";
import { FederationLinkClient } from "./federation-link/federation-link.client";
import { FederationLinkController } from "./federation-link/federation-link.controller";
import { LiveGateway } from "./live.gateway";
import { CompetitionAccessService } from "./services/competition-access.service";
import { CompetitionCacheService } from "./services/competition-cache.service";
import { CompetitionCheckInListService } from "./services/competition-checkin-list.service";
import { CompetitionManagementService } from "./services/competition-management.service";
import { CompetitionProgramQueryService } from "./services/competition-program-query.service";
import { CompetitionProgramService } from "./services/competition-program.service";
import { CompetitionQueryService } from "./services/competition-query.service";
import { CompetitionRegistrationService } from "./services/competition-registration.service";
import { CompetitionResultsService } from "./services/competition-results.service";
import { CompetitionResultsImportService } from "./services/competition-results-import.service";
import { CompetitionResultsStatusQueryService } from "./services/competition-results-status-query.service";
import { CompetitionTopTurnierIndexQueryService } from "./services/competition-topturnier-index-query.service";
import { CompetitionTopTurnierImportService } from "./services/competition-topturnier-import.service";
import { CompetitionTopTurnierUrlImportService } from "./services/competition-topturnier-url-import.service";
import { RegistrationNotificationService } from "./services/registration-notification.service";
import { CompetitionEventNotificationService } from "./services/competition-event-notification.service";
import { ResultsNotificationScheduler } from "./services/results-notification.scheduler";
import { CompetitionEventsDeductionService } from "./services/competition-events-deduction.service";
import { CompetitionSyncService } from "./services/competition-sync.service";
import { ffdSyncQueueOptions } from "./sync-queue.config";
import { SyncProcessor } from "./sync.processor";
import { FfdApiClient } from "./services/ffd-api.client";
import { WorkshopQueryService } from "./workshops/workshop-query.service";
import { WorkshopSyncService } from "./workshops/workshop-sync.service";
import { WorkshopsController } from "./workshops/workshops.controller";
import { FederalEventsController } from "./workshops/federal-events.controller";

@Module({
  imports: [
    AdminAuditModule,
    HttpModule,
    RedisModule,
    ClubsModule,
    LicenseQrModule,
    JwtModule.registerAsync({
      useFactory: (configService: ConfigService) => ({
        secret: configService.getOrThrow<string>("JWT_SECRET"),
      }),
      inject: [ConfigService],
    }),
    BullModule.registerQueue(ffdSyncQueueOptions),
  ],
  controllers: [
    CompetitionsController,
    AdminTopTurnierController,
    AdminCompetitionsController,
    FederationLinkController,
    WorkshopsController,
    FederalEventsController,
  ],
  providers: [
    CompetitionAccessService,
    CompetitionCheckInListService,
    CompetitionManagementService,
    CompetitionProgramQueryService,
    CompetitionProgramService,
    CompetitionQueryService,
    CompetitionRegistrationService,
    CompetitionResultsService,
    CompetitionResultsImportService,
    CompetitionResultsStatusQueryService,
    CompetitionTopTurnierImportService,
    CompetitionTopTurnierUrlImportService,
    CompetitionTopTurnierIndexQueryService,
    RegistrationNotificationService,
    CompetitionEventNotificationService,
    ResultsNotificationScheduler,
    CompetitionCacheService,
    CompetitionSyncService,
    FfdApiClient,
    WorkshopQueryService,
    WorkshopSyncService,
    CompetitionEventsDeductionService,
    FederationLinkClient,
    FederationEntriesService,
    FederationChangeService,
    LiveGateway,
    SyncProcessor,
  ],
  exports: [
    CompetitionManagementService,
    CompetitionRegistrationService,
    CompetitionResultsService,
    LiveGateway,
  ],
})
export class CompetitionsModule {}

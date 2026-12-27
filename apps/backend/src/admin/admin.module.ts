import { Module } from "@nestjs/common";
import { AnnouncementDeliveryModule } from "../announcements/announcement-delivery.module";
import { AuthModule } from "../auth/auth.module";
import { UsersModule } from "../users/users.module";
import { AdminAuditModule } from "./admin-audit.module";
import { AdminAnnouncementsController } from "./admin-announcements.controller";
import { AdminAnnouncementsService } from "./admin-announcements.service";
import { AdminClubDisciplinesController } from "./admin-club-disciplines.controller";
import { AdminClubDisciplinesService } from "./admin-club-disciplines.service";
import { AdminCommitteesController } from "./admin-committees.controller";
import { AdminCommitteesService } from "./admin-committees.service";
import { AdminDisciplinesController } from "./admin-disciplines.controller";
import { AdminDisciplinesService } from "./admin-disciplines.service";
import { AdminSearchController } from "./admin-search.controller";
import { AdminSearchQueryService } from "./admin-search.query-service";
import { AdminClubsQueryService } from "./admin-clubs.query-service";
import { AdminClubsService } from "./admin-clubs.service";
import { AdminUsersQueryService } from "./admin-users.query-service";
import { AdminUsersService } from "./admin-users.service";
import { AdminController } from "./admin.controller";
import { AdminStatsController } from "./admin-stats.controller";
import { AdminReferenceService } from "./admin-reference.service";
import { AdminStatsQueryService } from "./admin-stats.query-service";
import { AdminUserAccountsService } from "./admin-user-accounts.service";
import { AdminUserIdentifiersService } from "./admin-user-identifiers.service";

@Module({
  imports: [
    AdminAuditModule,
    AnnouncementDeliveryModule,
    AuthModule,
    UsersModule,
  ],
  controllers: [
    AdminController,
    AdminAnnouncementsController,
    AdminClubDisciplinesController,
    AdminCommitteesController,
    AdminDisciplinesController,
    AdminSearchController,
    AdminStatsController,
  ],
  providers: [
    AdminAnnouncementsService,
    AdminClubDisciplinesService,
    AdminClubsQueryService,
    AdminClubsService,
    AdminCommitteesService,
    AdminDisciplinesService,
    AdminReferenceService,
    AdminSearchQueryService,
    AdminStatsQueryService,
    AdminUserAccountsService,
    AdminUserIdentifiersService,
    AdminUsersQueryService,
    AdminUsersService,
  ],
})
export class AdminModule {}

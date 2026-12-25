import { Module } from "@nestjs/common";
import { ClubAnnouncementsModule } from "../announcements/club-announcements.module";
import { ClubsModule } from "../clubs/clubs.module";
import { PrismaModule } from "../prisma/prisma.module";
import { ClubMembershipsController } from "./club-memberships.controller";
import { ClubMembershipsQueryService } from "./club-memberships.query-service";
import { ClubMembershipsService } from "./club-memberships.service";

/** Season membership campaigns of the clubs (#647). */
@Module({
  imports: [PrismaModule, ClubsModule, ClubAnnouncementsModule],
  controllers: [ClubMembershipsController],
  providers: [ClubMembershipsService, ClubMembershipsQueryService],
})
export class ClubMembershipsModule {}

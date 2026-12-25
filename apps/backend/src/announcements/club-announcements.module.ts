import { Module } from "@nestjs/common";
import { ClubsModule } from "../clubs/clubs.module";
import { PrismaModule } from "../prisma/prisma.module";
import { AnnouncementDeliveryModule } from "./announcement-delivery.module";
import { ClubAnnouncementsController } from "./club-announcements.controller";
import { ClubAnnouncementsService } from "./club-announcements.service";

/** Announcements of a club to its members (#646). */
@Module({
  imports: [PrismaModule, ClubsModule, AnnouncementDeliveryModule],
  controllers: [ClubAnnouncementsController],
  providers: [ClubAnnouncementsService],
  exports: [ClubAnnouncementsService],
})
export class ClubAnnouncementsModule {}

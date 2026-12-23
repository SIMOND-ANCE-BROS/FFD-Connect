import { Module } from "@nestjs/common";
import { NotificationsModule } from "../notifications/notifications.module";
import { PrismaModule } from "../prisma/prisma.module";
import { AnnouncementDeliveryService } from "./announcement-delivery.service";

@Module({
  imports: [PrismaModule, NotificationsModule],
  providers: [AnnouncementDeliveryService],
  exports: [AnnouncementDeliveryService],
})
export class AnnouncementDeliveryModule {}

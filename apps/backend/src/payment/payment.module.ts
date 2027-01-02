import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { ClubsModule } from "../clubs/clubs.module";
import { PrismaModule } from "../prisma/prisma.module";
import { AdminRefundsDueController } from "./admin-refunds-due.controller";
import { AdminRefundsDueQueryService } from "./admin-refunds-due-query.service";
import { ClubRefundsDueController } from "./club-refunds-due.controller";
import { ClubRefundsDueQueryService } from "./club-refunds-due-query.service";
import { HelloAssoPaymentConnector } from "./connectors/helloasso-payment.connector";
import { PaymentConnectorRegistry } from "./connectors/payment-connector.registry";
import { HelloAssoApiModule } from "./helloasso-api.module";
import { HelloAssoNotificationService } from "./helloasso-notification.service";
import { PaymentNotificationService } from "./payment-notification.service";
import { PaymentController } from "./payment.controller";
import { PaymentReturnController } from "./payment-return.controller";
import { PaymentService } from "./payment.service";
import { RefundOwedAlertService } from "./refund-owed-alert.service";
import { SeatHoldService } from "./seat-hold.service";
import { SeatOccupancyController } from "./seat-occupancy.controller";
import { SeatOccupancyQueryService } from "./seat-occupancy-query.service";
import { SeatReleaseService } from "./seat-release.service";

// NotificationsService comes from the @Global() NotificationsModule.
@Module({
  imports: [PrismaModule, ConfigModule, ClubsModule, HelloAssoApiModule],
  controllers: [
    PaymentController,
    PaymentReturnController,
    AdminRefundsDueController,
    ClubRefundsDueController,
    SeatOccupancyController,
  ],
  providers: [
    AdminRefundsDueQueryService,
    ClubRefundsDueQueryService,
    HelloAssoPaymentConnector,
    PaymentConnectorRegistry,
    HelloAssoNotificationService,
    PaymentNotificationService,
    PaymentService,
    RefundOwedAlertService,
    SeatHoldService,
    SeatOccupancyQueryService,
    SeatReleaseService,
  ],
  exports: [HelloAssoApiModule, PaymentService],
})
export class PaymentModule {}

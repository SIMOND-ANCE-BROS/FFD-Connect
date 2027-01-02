import { Module } from "@nestjs/common";
import { ClubDisciplinesController } from "./club-disciplines.controller";
import { ClubDisciplinesQueryService } from "./club-disciplines.query-service";
import { ClubDisciplinesService } from "./club-disciplines.service";
import { ClubPaymentProviderQueryService } from "./club-payment-provider.query-service";
import { ClubPaymentProviderService } from "./club-payment-provider.service";
import { ClubRegistrationModeQueryService } from "./club-registration-mode.query-service";
import { ClubsController } from "./clubs.controller";
import { PartnerRequestController } from "./partner-request.controller";
import { PartnerRequestQueryService } from "./partner-request-query.service";
import { PartnerRequestService } from "./partner-request.service";
import { ClubsHelloAssoService } from "./clubs-helloasso.service";
import { ClubsService } from "./clubs.service";
import { PartnershipQueryService } from "./partnership-query.service";
import { PartnershipService } from "./partnership.service";
import { PrismaModule } from "../prisma/prisma.module";
import { HelloAssoApiModule } from "../payment/helloasso-api.module";
import { SecretCipherModule } from "../common/crypto/secret-cipher.module";
import { SoloTeamService } from "./solo-team.service";

@Module({
  imports: [PrismaModule, SecretCipherModule, HelloAssoApiModule],
  controllers: [
    ClubsController,
    ClubDisciplinesController,
    PartnerRequestController,
  ],
  providers: [
    ClubDisciplinesQueryService,
    ClubDisciplinesService,
    ClubRegistrationModeQueryService,
    ClubPaymentProviderQueryService,
    ClubPaymentProviderService,
    ClubsService,
    ClubsHelloAssoService,
    PartnershipService,
    PartnershipQueryService,
    PartnerRequestService,
    PartnerRequestQueryService,
    SoloTeamService,
  ],
  exports: [
    ClubsService,
    ClubsHelloAssoService,
    PartnershipService,
    SoloTeamService,
  ],
})
export class ClubsModule {}

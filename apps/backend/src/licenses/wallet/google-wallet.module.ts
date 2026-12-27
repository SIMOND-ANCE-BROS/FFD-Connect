import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { CircuitBreakerModule } from "../../common/circuit-breaker/circuit-breaker.module";
import { PrismaModule } from "../../prisma/prisma.module";
import { LicenseQrModule } from "../qr/license-qr.module";
import { GoogleWalletPassService } from "./google-wallet-pass.service";
import { GoogleWalletClient } from "./google-wallet.client";
import { GoogleWalletController } from "./google-wallet.controller";

/**
 * Google Wallet license pass (#165). Exports the service so the license
 * payloads (`/licenses/my`, `/users/me`) can tell the app whether to offer it.
 */
@Module({
  // No default secret: each token is signed with the service account key.
  imports: [
    PrismaModule,
    LicenseQrModule,
    CircuitBreakerModule,
    JwtModule.register({}),
  ],
  controllers: [GoogleWalletController],
  providers: [GoogleWalletClient, GoogleWalletPassService],
  exports: [GoogleWalletPassService],
})
export class GoogleWalletModule {}

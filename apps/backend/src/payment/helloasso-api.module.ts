import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { HelloAssoService } from "./hello-asso.service";

/**
 * HelloAsso HTTP client alone (#1582): shared by the payment flow and by the
 * club settings, which `PaymentModule` itself imports.
 */
@Module({
  imports: [ConfigModule],
  providers: [HelloAssoService],
  exports: [HelloAssoService],
})
export class HelloAssoApiModule {}

import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { DisciplineCatalogQueryService } from "./discipline-catalog.query-service";
import { DisciplinesController } from "./disciplines.controller";
import { MyCapabilitiesController } from "./my-capabilities.controller";
import { MyCapabilitiesQueryService } from "./my-capabilities.query-service";

/** Catalog of dance domains and disciplines (ADR-0026, #1022). */
@Module({
  imports: [PrismaModule],
  controllers: [DisciplinesController, MyCapabilitiesController],
  providers: [DisciplineCatalogQueryService, MyCapabilitiesQueryService],
  exports: [DisciplineCatalogQueryService],
})
export class DisciplinesModule {}

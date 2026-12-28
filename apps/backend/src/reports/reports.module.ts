import { Module } from "@nestjs/common";
import { GitHubReportsService } from "./github-reports.service";
import { ReportsController } from "./reports.controller";
import { ReportsService } from "./reports.service";
import { PrismaModule } from "../prisma/prisma.module";

@Module({
  imports: [PrismaModule],
  controllers: [ReportsController],
  providers: [ReportsService, GitHubReportsService],
})
export class ReportsModule {}

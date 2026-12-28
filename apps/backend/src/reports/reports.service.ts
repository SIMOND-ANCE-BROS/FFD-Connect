import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { CreateReportDto } from "./dto/create-report.dto";
import { GitHubReportsService } from "./github-reports.service";

@Injectable()
export class ReportsService {
  private readonly logger = new Logger(ReportsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly githubReports: GitHubReportsService,
  ) {}

  /**
   * Saves a report, then copies it to the private GitHub repository the
   * developers read (#1390). The copy runs in the background: a GitHub outage
   * never fails the user's report.
   */
  async create(data: CreateReportDto) {
    const report = await this.prisma.bugReport.create({
      data: {
        userId: data.userId,
        message: this.formatMessage(data),
        stackTrace: data.stackTrace,
        deviceInfo: data.deviceInfo,
      },
    });

    this.logger.log(`Report ${report.id} received (${data.type})`);

    this.githubReports
      .send(report.id, data)
      .catch((err: unknown) =>
        this.logger.error(
          `Report ${report.id} not copied to GitHub`,
          err instanceof Error ? err.stack : undefined,
        ),
      );

    return report;
  }

  /** Everything needed to read a report from its database row alone. */
  private formatMessage(data: CreateReportDto): string {
    const tags = [data.type, data.module ?? "General", data.severity]
      .filter(Boolean)
      .map((tag) => `[${tag}]`)
      .join("");
    return [
      `${tags} ${data.title}`,
      data.description,
      data.steps ? `Steps:\n${data.steps}` : null,
      data.appVersion ? `App: ${data.appVersion}` : null,
    ]
      .filter(Boolean)
      .join("\n\n");
  }
}

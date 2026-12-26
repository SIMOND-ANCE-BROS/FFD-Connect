import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { CircuitBreakerService } from "../common/circuit-breaker/circuit-breaker.service";
import { withTimeout } from "../utils/timeout.utils";
import { CreateReportDto } from "./dto/create-report.dto";

const GITHUB_API = "https://api.github.com";
const REQUEST_TIMEOUT_MS = 8_000;
/** GitHub refuses an issue body above 65,536 characters. */
const LOGS_MAX_LENGTH = 30_000;
const STACK_TRACE_MAX_LENGTH = 10_000;

/** Values sent by the app's report form. */
const AREA_LABELS: Record<string, string> = {
  Connexion: "area:auth",
  Licences: "area:license",
  Musique: "area:music",
  Compétition: "area:competitions",
  Carrière: "area:career",
  Club: "area:club",
  Notifications: "area:notifications",
  Thème: "area:display",
};

/**
 * Copies the reports sent from the app to a GitHub repository (#1390).
 *
 * The repository must be PRIVATE: a report holds what a user wrote and the
 * app's recent log. This is checked before each issue, so a wrong setting or a
 * repository made public later never publishes one.
 */
@Injectable()
export class GitHubReportsService {
  private readonly logger = new Logger(GitHubReportsService.name);
  private readonly token: string | undefined;
  private readonly owner: string | undefined;
  private readonly repo: string | undefined;

  constructor(
    configService: ConfigService,
    private readonly circuitBreaker: CircuitBreakerService,
  ) {
    this.token = configService.get<string>("GITHUB_TOKEN");
    this.owner = configService.get<string>("GITHUB_OWNER");
    this.repo = configService.get<string>("GITHUB_REPO");
  }

  async send(reportId: string, report: CreateReportDto): Promise<void> {
    if (!this.token || !this.owner || !this.repo) {
      this.logger.warn("GitHub reports not configured, issue skipped");
      return;
    }

    const repository = await this.request<{ private?: boolean }>("GET", "");
    if (repository.private !== true) {
      throw new Error("The GitHub repository for reports is not private");
    }

    const issue = await this.request<{ number: number }>("POST", "/issues", {
      title: report.title,
      body: this.issueBody(reportId, report),
      labels: this.issueLabels(report),
    });
    this.logger.log(`Report ${reportId} copied to issue ${issue.number}`);
  }

  private request<T>(
    method: "GET" | "POST",
    path: string,
    body?: object,
  ): Promise<T> {
    return this.circuitBreaker.fire("github-reports", () =>
      withTimeout(
        this.fetchJson<T>(method, path, body),
        REQUEST_TIMEOUT_MS,
        "github-reports",
      ),
    );
  }

  private async fetchJson<T>(
    method: "GET" | "POST",
    path: string,
    body?: object,
  ): Promise<T> {
    const response = await fetch(
      `${GITHUB_API}/repos/${this.owner}/${this.repo}${path}`,
      {
        method,
        headers: {
          Authorization: `Bearer ${this.token}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
    );
    if (!response.ok) {
      throw new Error(`GitHub API answered ${response.status}`);
    }
    return (await response.json()) as T;
  }

  private issueLabels(report: CreateReportDto): string[] {
    return [
      report.type === "BUG" ? "bug" : "idea",
      report.module ? AREA_LABELS[report.module] : undefined,
      report.severity ? `severity:${report.severity.toLowerCase()}` : undefined,
    ].filter((label): label is string => label !== undefined);
  }

  /**
   * The report id, never the account id: only the database links a report to
   * its author, and that link goes with the account.
   */
  private issueBody(reportId: string, report: CreateReportDto): string {
    return [
      report.description,
      report.steps ? `**Steps**\n${report.steps}` : null,
      [
        `- App: ${report.appVersion ?? "unknown"}`,
        `- Device: ${report.deviceInfo ?? "unknown"}`,
        `- Report: ${reportId}`,
      ].join("\n"),
      this.details("Stack trace", report.stackTrace, STACK_TRACE_MAX_LENGTH),
      this.details("Recent log", report.logs, LOGS_MAX_LENGTH),
    ]
      .filter(Boolean)
      .join("\n\n");
  }

  /** Folded block; keeps the end of a long text, the most recent part. */
  private details(
    summary: string,
    text: string | undefined,
    maxLength: number,
  ): string | null {
    if (!text) return null;
    return `<details><summary>${summary}</summary>\n\n\`\`\`\`\`\n${text.slice(-maxLength)}\n\`\`\`\`\`\n\n</details>`;
  }
}

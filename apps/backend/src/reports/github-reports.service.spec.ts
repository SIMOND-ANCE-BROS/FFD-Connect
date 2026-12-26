import { ConfigService } from "@nestjs/config";
import { CircuitBreakerService } from "../common/circuit-breaker/circuit-breaker.service";
import { CreateReportDto } from "./dto/create-report.dto";
import { GitHubReportsService } from "./github-reports.service";

const CONFIG: Record<string, string> = {
  GITHUB_TOKEN: "token",
  GITHUB_OWNER: "owner",
  GITHUB_REPO: "reports",
};

const report: CreateReportDto = {
  userId: "account-1",
  type: "BUG",
  title: "Écran noir",
  description: "Écran noir au lancement",
  module: "Musique",
  severity: "HIGH",
  appVersion: "0.3.2 (90)",
  deviceInfo: "ios 26 · iPhone XS",
  logs: "log line",
};

const answer = (body: object, status = 200) => ({
  ok: status < 400,
  status,
  json: () => Promise.resolve(body),
});

describe("GitHubReportsService", () => {
  const originalFetch = global.fetch;
  const fetchMock = jest.fn();
  const serviceWith = (config: Record<string, string>) =>
    new GitHubReportsService(
      { get: (key: string) => config[key] } as unknown as ConfigService,
      new CircuitBreakerService(),
    );

  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock;
  });
  afterAll(() => {
    global.fetch = originalFetch;
  });

  const sentIssue = () =>
    JSON.parse(fetchMock.mock.calls[1][1].body as string) as {
      title: string;
      body: string;
      labels: string[];
    };

  it("creates an issue in the private repository", async () => {
    fetchMock
      .mockResolvedValueOnce(answer({ private: true }))
      .mockResolvedValueOnce(answer({ number: 7 }, 201));

    await serviceWith(CONFIG).send("r1", report);

    expect(fetchMock.mock.calls[1][0]).toBe(
      "https://api.github.com/repos/owner/reports/issues",
    );
    const issue = sentIssue();
    expect(issue.title).toBe("Écran noir");
    expect(issue.labels).toEqual(["bug", "area:music", "severity:high"]);
    expect(issue.body).toContain("Écran noir au lancement");
    expect(issue.body).toContain("App: 0.3.2 (90)");
    expect(issue.body).toContain("log line");
  });

  it("names the report, never the account", async () => {
    fetchMock
      .mockResolvedValueOnce(answer({ private: true }))
      .mockResolvedValueOnce(answer({ number: 7 }, 201));

    await serviceWith(CONFIG).send("r1", report);

    expect(sentIssue().body).toContain("Report: r1");
    expect(sentIssue().body).not.toContain("account-1");
  });

  it.each([{ private: false }, {}])(
    "sends nothing to a repository not known as private: %j",
    async (repository) => {
      fetchMock.mockResolvedValueOnce(answer(repository));

      await expect(serviceWith(CONFIG).send("r1", report)).rejects.toThrow(
        "not private",
      );
      expect(fetchMock).toHaveBeenCalledTimes(1);
    },
  );

  it("keeps the body under GitHub's limit, with the end of the log", async () => {
    fetchMock
      .mockResolvedValueOnce(answer({ private: true }))
      .mockResolvedValueOnce(answer({ number: 7 }, 201));

    await serviceWith(CONFIG).send("r1", {
      ...report,
      description: "d".repeat(5000),
      stackTrace: "s".repeat(80_000),
      logs: `${"l".repeat(80_000)}last line`,
    });

    expect(sentIssue().body.length).toBeLessThan(65_536);
    expect(sentIssue().body).toContain("last line");
  });

  it("fails when GitHub refuses", async () => {
    fetchMock.mockResolvedValueOnce(answer({}, 401));

    await expect(serviceWith(CONFIG).send("r1", report)).rejects.toThrow("401");
  });

  it("does nothing without its settings", async () => {
    await serviceWith({}).send("r1", report);

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

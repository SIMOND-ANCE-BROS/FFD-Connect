import { Logger } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { CreateReportDto } from "./dto/create-report.dto";
import { GitHubReportsService } from "./github-reports.service";
import { ReportsService } from "./reports.service";

const report: CreateReportDto = {
  userId: "u1",
  type: "BUG",
  title: "Écran noir",
  description: "Écran noir au lancement",
  module: "Musique",
  severity: "HIGH",
  appVersion: "0.3.2 (90)",
};

describe("ReportsService", () => {
  const create = jest.fn();
  const send = jest.fn();
  const service = new ReportsService(
    { bugReport: { create } } as unknown as PrismaService,
    { send } as unknown as GitHubReportsService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    create.mockResolvedValue({ id: "r1" });
    send.mockResolvedValue(undefined);
  });

  it("stores the severity and app version with the message (#1391)", async () => {
    await service.create(report);

    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: "u1",
        message:
          "[BUG][Musique][HIGH] Écran noir\n\nÉcran noir au lancement\n\nApp: 0.3.2 (90)",
      }),
    });
  });

  it("copies the saved report to GitHub", async () => {
    await expect(service.create(report)).resolves.toEqual({ id: "r1" });
    expect(send).toHaveBeenCalledWith("r1", report);
  });

  it("still answers when the copy fails", async () => {
    const logged = jest.spyOn(Logger.prototype, "error").mockImplementation();
    send.mockRejectedValue(new Error("down"));

    await expect(service.create(report)).resolves.toEqual({ id: "r1" });
    await new Promise(setImmediate);

    expect(logged).toHaveBeenCalledWith(
      "Report r1 not copied to GitHub",
      expect.any(String),
    );
  });

  it("never logs what the user wrote", async () => {
    const logged = jest.spyOn(Logger.prototype, "log").mockImplementation();

    await service.create(report);

    expect(JSON.stringify(logged.mock.calls)).not.toContain("Écran noir");
  });
});

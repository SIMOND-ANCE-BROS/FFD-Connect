import { NotFoundException } from "@nestjs/common";
import { createMockPrismaService } from "../../../test/mocks/prisma.mock";
import { PrismaService } from "../../prisma/prisma.service";
import {
  CHECK_IN_LIST_MAX,
  CompetitionCheckInListService,
} from "./competition-checkin-list.service";
import { CompetitionResultsService } from "./competition-results.service";

describe("CompetitionCheckInListService", () => {
  const prisma = createMockPrismaService();
  const assertVolunteerLink = jest.fn();
  const service = new CompetitionCheckInListService(
    prisma as unknown as PrismaService,
    { assertVolunteerLink } as unknown as CompetitionResultsService,
  );
  const row = (id: string | null, feePaid: boolean) => ({
    feePaid,
    user: { license: id ? { id } : null },
  });

  beforeEach(() => {
    jest.resetAllMocks();
    jest.useFakeTimers({ now: new Date("2027-01-16T08:00:00Z") });
    prisma.competition.findUnique.mockResolvedValue({
      date: new Date("2027-01-16T00:00:00Z"),
      endDate: new Date("2027-01-17T00:00:00Z"),
    } as never);
    prisma.registration.findMany.mockResolvedValue([
      row("both", false),
      row("both", true),
      row("paid", true),
      row("unpaid", false),
      row(null, true),
    ] as never);
  });
  afterEach(() => jest.useRealTimers());

  it("lists each licence once: one paid event is enough", async () => {
    await expect(service.get("c1")).resolves.toEqual({
      paid: ["both", "paid"],
      unpaid: ["unpaid"],
      generatedAt: new Date("2027-01-16T08:00:00Z"),
      expiresAt: new Date("2027-01-17T23:00:00Z"),
    });
    const args = prisma.registration.findMany.mock.calls[0][0];
    expect(args?.where).toMatchObject({
      event: { competitionId: "c1" },
      status: "CONFIRMED",
    });
    expect(args?.take).toBe(CHECK_IN_LIST_MAX);
    // Licence id and payment: nothing that names anyone.
    expect(args?.select).toEqual({
      feePaid: true,
      user: { select: { license: { select: { id: true } } } },
    });
  });

  it.each([
    ["2027-01-14T22:59:59Z", false],
    ["2027-01-14T23:00:00Z", true],
    ["2027-01-17T22:59:59Z", true],
    ["2027-01-17T23:00:00Z", false],
  ])(
    "is served from the day before to the last day (%s)",
    async (now, open) => {
      jest.setSystemTime(new Date(now));
      const list = service.get("c1");
      if (open) await expect(list).resolves.toBeDefined();
      else await expect(list).rejects.toThrow(NotFoundException);
    },
  );

  it("refuses an unknown competition", async () => {
    prisma.competition.findUnique.mockResolvedValue(null);
    await expect(service.get("c1")).rejects.toThrow(NotFoundException);
  });

  it("checks the volunteer link before reading anything", async () => {
    assertVolunteerLink.mockRejectedValue(new Error("refused"));
    await expect(service.getForVolunteer("c1", "t")).rejects.toThrow("refused");
    expect(assertVolunteerLink).toHaveBeenCalledWith("c1", "t");
    expect(prisma.competition.findUnique).not.toHaveBeenCalled();

    assertVolunteerLink.mockResolvedValue(undefined);
    await expect(service.getForVolunteer("c1", "t")).resolves.toBeDefined();
  });
});

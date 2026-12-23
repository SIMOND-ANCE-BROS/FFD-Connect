import { NotFoundException } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { DeepMockProxy, mockDeep } from "jest-mock-extended";
import type { RequestWithUser } from "../auth/interfaces/jwt-payload.interface";
import {
  readClubDisciplines,
  replaceClubDisciplines,
} from "../disciplines/club-disciplines";
import { PrismaService } from "../prisma/prisma.service";
import { AdminAuditService } from "./admin-audit.service";
import { AdminClubDisciplinesController } from "./admin-club-disciplines.controller";
import { AdminClubDisciplinesService } from "./admin-club-disciplines.service";

jest.mock("../disciplines/club-disciplines", () => ({
  ...jest.requireActual<object>("../disciplines/club-disciplines"),
  readClubDisciplines: jest.fn(),
  replaceClubDisciplines: jest.fn(),
}));

const read = jest.mocked(readClubDisciplines);
const replace = jest.mocked(replaceClubDisciplines);
const stored = { disciplines: [], capabilities: [], declared: true };

describe("Admin club disciplines (#1025)", () => {
  let prisma: DeepMockProxy<PrismaClient>;
  let audit: { record: jest.Mock };
  let controller: AdminClubDisciplinesController;
  const req = { user: { userId: "admin-1" } } as RequestWithUser;

  beforeEach(() => {
    jest.clearAllMocks();
    prisma = mockDeep<PrismaClient>();
    prisma.$transaction.mockImplementation(((fn: (tx: unknown) => unknown) =>
      fn(prisma)) as never);
    audit = { record: jest.fn() };
    controller = new AdminClubDisciplinesController(
      new AdminClubDisciplinesService(
        prisma as unknown as PrismaService,
        audit as unknown as AdminAuditService,
      ),
    );
    read.mockResolvedValue(stored);
  });

  it("reads the disciplines of a club, 404 when it does not exist", async () => {
    prisma.club.findUnique.mockResolvedValueOnce({ id: "c1" } as never);
    await expect(controller.getClubDisciplines("c1")).resolves.toBe(stored);
    prisma.club.findUnique.mockResolvedValueOnce(null);
    await expect(controller.getClubDisciplines("nope")).rejects.toThrow(
      NotFoundException,
    );
  });

  it("replaces the list and audits the change in the same transaction", async () => {
    replace.mockResolvedValue({ before: ["LATIN"], after: ["STANDARD"] });
    await expect(
      controller.setClubDisciplines(
        "c1",
        { disciplineCodes: ["STANDARD"] },
        req,
      ),
    ).resolves.toBe(stored);
    expect(replace).toHaveBeenCalledWith(prisma, "c1", ["STANDARD"]);
    expect(audit.record).toHaveBeenCalledWith(prisma, {
      actorId: "admin-1",
      action: "CLUB_UPDATE",
      targetType: "CLUB",
      targetId: "c1",
      before: { disciplines: ["LATIN"] },
      after: { disciplines: ["STANDARD"] },
    });
  });

  it("audits nothing when the list is unchanged", async () => {
    replace.mockResolvedValue({ before: ["LATIN"], after: ["LATIN"] });
    await controller.setClubDisciplines(
      "c1",
      { disciplineCodes: ["LATIN"] },
      req,
    );
    expect(audit.record).not.toHaveBeenCalled();
  });
});

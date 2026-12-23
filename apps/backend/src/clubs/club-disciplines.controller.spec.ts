import { BadRequestException } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { DeepMockProxy, mockDeep } from "jest-mock-extended";
import type { RequestWithUser } from "../auth/interfaces/jwt-payload.interface";
import {
  readClubDisciplines,
  replaceClubDisciplines,
} from "../disciplines/club-disciplines";
import { PrismaService } from "../prisma/prisma.service";
import { ClubDisciplinesController } from "./club-disciplines.controller";
import { ClubDisciplinesQueryService } from "./club-disciplines.query-service";
import { ClubDisciplinesService } from "./club-disciplines.service";
import { ClubsService } from "./clubs.service";

jest.mock("../disciplines/club-disciplines", () => ({
  ...jest.requireActual<object>("../disciplines/club-disciplines"),
  readClubDisciplines: jest.fn(),
  replaceClubDisciplines: jest.fn(),
}));

const replace = jest.mocked(replaceClubDisciplines);
const stored = { disciplines: [], capabilities: [], declared: true };

describe("ClubDisciplinesController (#1025)", () => {
  let prisma: DeepMockProxy<PrismaClient>;
  let clubs: { getClubIdForOrganizer: jest.Mock };
  let query: { getMyClubDisciplines: jest.Mock };
  let controller: ClubDisciplinesController;
  const req = { user: { userId: "u1" } } as RequestWithUser;

  beforeEach(() => {
    jest.clearAllMocks();
    prisma = mockDeep<PrismaClient>();
    prisma.$transaction.mockImplementation(((fn: (tx: unknown) => unknown) =>
      fn(prisma)) as never);
    clubs = { getClubIdForOrganizer: jest.fn().mockResolvedValue("c1") };
    query = { getMyClubDisciplines: jest.fn().mockResolvedValue(stored) };
    controller = new ClubDisciplinesController(
      query as unknown as ClubDisciplinesQueryService,
      new ClubDisciplinesService(
        prisma as unknown as PrismaService,
        clubs as unknown as ClubsService,
      ),
    );
    jest.mocked(readClubDisciplines).mockResolvedValue(stored);
  });

  it("reads the connected user's club", async () => {
    await expect(controller.getMyClubDisciplines(req)).resolves.toBe(stored);
    expect(query.getMyClubDisciplines).toHaveBeenCalledWith("u1");
  });

  it("writes the club of the connected account, never one from the body", async () => {
    await expect(
      controller.setMyClubDisciplines(req, { disciplineCodes: ["LATIN"] }),
    ).resolves.toBe(stored);
    expect(clubs.getClubIdForOrganizer).toHaveBeenCalledWith("u1");
    expect(replace).toHaveBeenCalledWith(prisma, "c1", ["LATIN"]);
  });

  it("writes nothing for an account that runs no club", async () => {
    clubs.getClubIdForOrganizer.mockRejectedValue(new BadRequestException());
    await expect(
      controller.setMyClubDisciplines(req, { disciplineCodes: ["LATIN"] }),
    ).rejects.toThrow(BadRequestException);
    expect(replace).not.toHaveBeenCalled();
  });
});

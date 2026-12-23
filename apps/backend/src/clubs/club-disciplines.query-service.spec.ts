import { PrismaClient } from "@prisma/client";
import { DeepMockProxy, mockDeep } from "jest-mock-extended";
import { PrismaService } from "../prisma/prisma.service";
import { ClubDisciplinesQueryService } from "./club-disciplines.query-service";

describe("ClubDisciplinesQueryService (#1025)", () => {
  let prisma: DeepMockProxy<PrismaClient>;
  let service: ClubDisciplinesQueryService;
  const empty = { disciplines: [], capabilities: [], declared: false };

  beforeEach(() => {
    prisma = mockDeep<PrismaClient>();
    service = new ClubDisciplinesQueryService(
      prisma as unknown as PrismaService,
    );
    prisma.discipline.findMany.mockResolvedValue([
      {
        code: "LATIN",
        label: "Danses latines",
        domain: {
          code: "LATINES_STANDARDS",
          label: "Latines & standards",
          capabilities: ["COUPLE"],
        },
      },
    ] as never);
  });

  const user = (clubId: string | null, clubName: string | null) =>
    prisma.user.findUnique.mockResolvedValue({ clubId, clubName } as never);

  it("reads the linked club", async () => {
    user("club-1", "Stale Name");
    const result = await service.getMyClubDisciplines("u1");
    expect(result.capabilities).toEqual(["COUPLE"]);
    expect(prisma.discipline.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { clubs: { some: { clubId: "club-1" } } },
      }),
    );
  });

  it("resolves a legacy account to the one club its name designates", async () => {
    user(null, "Club A");
    prisma.club.findMany.mockResolvedValue([{ id: "club-7" }] as never);
    await service.getMyClubDisciplines("u1");
    expect(prisma.discipline.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { clubs: { some: { clubId: "club-7" } } },
      }),
    );
  });

  it("is empty for a user without a club, and for an unknown user", async () => {
    user(null, null);
    prisma.club.findMany.mockResolvedValue([]);
    await expect(service.getMyClubDisciplines("u1")).resolves.toEqual(empty);
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(service.getMyClubDisciplines("u2")).resolves.toEqual(empty);
    expect(prisma.discipline.findMany).not.toHaveBeenCalled();
  });
});

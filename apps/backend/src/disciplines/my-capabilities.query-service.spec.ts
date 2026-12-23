import { PrismaClient } from "@prisma/client";
import { DeepMockProxy, mockDeep } from "jest-mock-extended";
import { PrismaService } from "../prisma/prisma.service";
import { MyCapabilitiesQueryService } from "./my-capabilities.query-service";

const domainRow = (code: string, capabilities: string[]) => ({
  code,
  label: code,
  domain: { code: `D_${code}`, label: code, capabilities },
});

describe("MyCapabilitiesQueryService (#1026)", () => {
  let prisma: DeepMockProxy<PrismaClient>;
  let service: MyCapabilitiesQueryService;

  beforeEach(() => {
    prisma = mockDeep<PrismaClient>();
    service = new MyCapabilitiesQueryService(
      prisma as unknown as PrismaService,
    );
    prisma.club.findMany.mockResolvedValue([]);
  });

  const user = (clubId: string | null, ...own: string[][]) =>
    prisma.user.findUnique.mockResolvedValue({
      clubId,
      clubName: null,
      disciplines: own.map((capabilities) => ({
        discipline: { domain: { capabilities } },
      })),
    } as never);
  /** Rows of the club's own list, then of the default domain. */
  const catalog = (club: unknown[], byDefault: unknown[] = []) =>
    prisma.discipline.findMany
      .mockResolvedValueOnce(club as never)
      .mockResolvedValueOnce(byDefault as never);

  it("unites the dancer's disciplines and their club's", async () => {
    user("c1", ["TEAM"]);
    catalog([domainRow("ROCK", ["COUPLE", "TEAM", "UNKNOWN"])]);
    await expect(service.getMyCapabilities("u1")).resolves.toEqual([
      "TEAM",
      "COUPLE",
    ]);
  });

  it("does not give sport dance to a dancer because their club declared nothing", async () => {
    user("c1", ["TEAM"]);
    catalog([], [domainRow("LATIN", ["PASSPORT"])]);
    await expect(service.getMyCapabilities("u1")).resolves.toEqual(["TEAM"]);
  });

  it("finds the club by its name when the account is not linked to it", async () => {
    prisma.user.findUnique.mockResolvedValue({
      clubId: null,
      clubName: "Rock Club",
      disciplines: [],
    } as never);
    prisma.club.findMany.mockResolvedValue([{ id: "c1" }] as never);
    catalog([domainRow("ROCK", ["COUPLE"])]);
    await expect(service.getMyCapabilities("u1")).resolves.toEqual(["COUPLE"]);
  });

  it("falls back to sport dance for an account that no longer exists", async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.discipline.findMany.mockResolvedValueOnce([
      domainRow("LATIN", ["PASSPORT"]),
    ] as never);
    await expect(service.getMyCapabilities("u1")).resolves.toEqual([
      "PASSPORT",
    ]);
  });

  it("can be empty: a declared discipline without any capability", async () => {
    user(null, []);
    await expect(service.getMyCapabilities("u1")).resolves.toEqual([]);
  });

  it("uses the club's list for an account without disciplines", async () => {
    user("c1");
    catalog([domainRow("ROCK", ["COUPLE"])]);
    await expect(service.getMyCapabilities("u1")).resolves.toEqual(["COUPLE"]);
  });

  it.each([null, "c1"])(
    "falls back to sport dance when nothing is declared (club %p)",
    async (clubId) => {
      user(clubId);
      const sport = [domainRow("LATIN", ["PASSPORT"])];
      if (clubId) catalog([], sport);
      else prisma.discipline.findMany.mockResolvedValueOnce(sport as never);
      await expect(service.getMyCapabilities("u1")).resolves.toEqual([
        "PASSPORT",
      ]);
    },
  );
});

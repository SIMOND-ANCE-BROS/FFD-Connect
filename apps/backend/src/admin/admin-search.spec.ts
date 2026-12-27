import { GUARDS_METADATA } from "@nestjs/common/constants";
import { UserRole } from "@prisma/client";
import {
  createMockPrismaService,
  type MockPrismaService,
} from "../../test/mocks/prisma.mock";
import { ROLES_KEY } from "../auth/decorators/roles.decorator";
import { RolesGuard } from "../auth/guards/roles.guard";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import type { PrismaService } from "../prisma/prisma.service";
import { AdminSearchController } from "./admin-search.controller";
import {
  ADMIN_SEARCH_CANDIDATES,
  ADMIN_SEARCH_TAKE,
  AdminSearchQueryService,
} from "./admin-search.query-service";
import { byRelevance, searchWords } from "./admin-search.where";

describe("Back-office search (#1423)", () => {
  let prisma: MockPrismaService;
  let service: AdminSearchQueryService;

  beforeEach(() => {
    prisma = createMockPrismaService();
    service = new AdminSearchQueryService(prisma as unknown as PrismaService);
    prisma.user.findMany.mockResolvedValue([]);
    prisma.club.findMany.mockResolvedValue([]);
    prisma.competition.findMany.mockResolvedValue([]);
  });

  it("is guarded and restricted to ADMIN at class level", () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, AdminSearchController)).toEqual(
      [JwtAuthGuard, RolesGuard],
    );
    expect(Reflect.getMetadata(ROLES_KEY, AdminSearchController)).toEqual([
      UserRole.ADMIN,
    ]);
  });

  it("splits the search into at most six words, without the empty ones", () => {
    expect(searchWords("  Zoé   Martin ")).toEqual(["Zoé", "Martin"]);
    expect(searchWords("a b c d e f g h")).toHaveLength(6);
    // A lone combining accent folds to nothing: it would match every row.
    expect(searchWords("\u0301")).toEqual([]);
  });

  it("bounds each kind of record", async () => {
    const many = Array.from({ length: 9 }, (_, i) => ({
      id: `c${i}`,
      name: `Club ${i} a`,
      disabledAt: null,
    }));
    prisma.club.findMany.mockResolvedValue(many as never);
    expect((await service.search("club a")).clubs).toHaveLength(
      ADMIN_SEARCH_TAKE,
    );
    for (const model of [prisma.user, prisma.club]) {
      expect(model.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ take: ADMIN_SEARCH_CANDIDATES }),
      );
    }
    expect(prisma.competition.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: ADMIN_SEARCH_TAKE }),
    );
  });

  it("puts the closest names first, whatever the accents", () => {
    const names = ["Alpha Club Danse", "Danse à Club", "Clûb D", "Mon club d"];
    expect(byRelevance(names, " club  d", (n) => [n])).toEqual([
      "Clûb D",
      "Alpha Club Danse",
      "Mon club d",
      "Danse à Club",
    ]);
  });

  it("queries nothing when no word is left", async () => {
    await expect(service.search("\u0301\u0301")).resolves.toEqual({
      users: [],
      clubs: [],
      competitions: [],
    });
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it("returns the licence number and whether the record is disabled", async () => {
    const person = {
      id: "u1",
      firstName: "Zoé",
      lastName: "Martin",
      email: "zoe@exemple.fr",
      clubName: null,
    };
    prisma.user.findMany.mockResolvedValue([
      { ...person, disabledAt: null, license: { number: "0042" } },
      { ...person, id: "u2", disabledAt: new Date(), license: null },
    ] as never);
    prisma.club.findMany.mockResolvedValue([
      { id: "c1", name: "Club A", disabledAt: new Date() },
    ] as never);
    const found = await service.search("zoe");
    expect(found.users).toEqual([
      { ...person, licenseNumber: "0042", disabled: false },
      { ...person, id: "u2", licenseNumber: null, disabled: true },
    ]);
    expect(found.clubs).toEqual([{ id: "c1", name: "Club A", disabled: true }]);
  });
});

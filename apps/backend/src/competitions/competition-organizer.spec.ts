import { PrismaClient } from "@prisma/client";
import { DeepMockProxy, mockDeep } from "jest-mock-extended";
import {
  clubIdToLink,
  clubMembersScopeOf,
  findClubIdByName,
  isOrganizedBy,
  isSameClub,
  matchClubByName,
  organizedByClubWhere,
} from "./competition-organizer";

describe("competition-organizer (#408)", () => {
  let prisma: DeepMockProxy<PrismaClient>;

  beforeEach(() => {
    prisma = mockDeep<PrismaClient>();
  });

  describe("matchClubByName", () => {
    it.each([undefined, null, "", "   "])(
      "matches nothing for a blank name (%p), without lookup",
      async (name) => {
        await expect(matchClubByName(prisma, name)).resolves.toEqual({
          kind: "none",
        });
        expect(prisma.club.findMany).not.toHaveBeenCalled();
      },
    );

    it("matches the one club, trimmed and case-insensitive, bounded to 2 rows", async () => {
      prisma.club.findMany.mockResolvedValue([{ id: "c1" }] as never);

      await expect(matchClubByName(prisma, "  club a ")).resolves.toEqual({
        kind: "match",
        clubId: "c1",
      });
      expect(prisma.club.findMany).toHaveBeenCalledWith({
        where: { name: { equals: "club a", mode: "insensitive" } },
        select: { id: true },
        orderBy: { id: "asc" },
        take: 2,
      });
    });

    it("reports no club", async () => {
      prisma.club.findMany.mockResolvedValue([]);
      await expect(matchClubByName(prisma, "Club A")).resolves.toEqual({
        kind: "none",
      });
    });

    it("reports two clubs differing only by case as ambiguous", async () => {
      prisma.club.findMany.mockResolvedValue([
        { id: "c1" },
        { id: "c2" },
      ] as never);
      await expect(matchClubByName(prisma, "Club X")).resolves.toEqual({
        kind: "ambiguous",
      });
      await expect(findClubIdByName(prisma, "Club X")).resolves.toBeNull();
    });
  });

  describe("isOrganizedBy (#625)", () => {
    it.each([
      ["linked to my club", "c1", "c1", true],
      ["linked to another club", "c2", "c1", false],
      ["not linked", null, "c1", false],
      ["not linked, account without club", null, null, false],
    ])("%s", (_case, organizerClubId, clubId, expected) => {
      expect(isOrganizedBy({ organizerClubId }, { clubId })).toBe(expected);
    });
  });

  describe("clubIdToLink (#625)", () => {
    it("keeps the link an account already has, without lookup", async () => {
      await expect(
        clubIdToLink(prisma, {
          clubId: "c1",
          clubName: "Stale copy",
        }),
      ).resolves.toBe("c1");
      expect(prisma.club.findMany).not.toHaveBeenCalled();
    });

    it("finds the one active club the name designates", async () => {
      prisma.club.findMany.mockResolvedValue([{ id: "c7" }] as never);
      prisma.club.findFirst.mockResolvedValue({ id: "c7" } as never);
      await expect(
        clubIdToLink(prisma, { clubId: null, clubName: " Club A " }),
      ).resolves.toBe("c7");
      expect(prisma.club.findFirst).toHaveBeenCalledWith({
        where: { id: "c7", disabledAt: null },
        select: { id: true },
      });
    });

    it("links nobody to a disabled club", async () => {
      prisma.club.findMany.mockResolvedValue([{ id: "c7" }] as never);
      prisma.club.findFirst.mockResolvedValue(null);
      await expect(
        clubIdToLink(prisma, { clubId: null, clubName: "Club A" }),
      ).resolves.toBeNull();
    });

    it("links nobody on an ambiguous or unknown name", async () => {
      prisma.club.findMany.mockResolvedValueOnce([
        { id: "c1" },
        { id: "c2" },
      ] as never);
      await expect(
        clubIdToLink(prisma, { clubId: null, clubName: "Club X" }),
      ).resolves.toBeNull();

      prisma.club.findMany.mockResolvedValueOnce([]);
      await expect(
        clubIdToLink(prisma, { clubId: null, clubName: "Inconnu" }),
      ).resolves.toBeNull();
      expect(prisma.club.findFirst).not.toHaveBeenCalled();
    });
  });

  describe("organizedByClubWhere", () => {
    it("matches the link only", () => {
      expect(organizedByClubWhere({ clubId: "c1" })).toEqual({
        organizerClubId: "c1",
      });
    });

    it("returns null for an actor without club id (#625)", () => {
      expect(organizedByClubWhere({ clubId: null })).toBeNull();
    });
  });

  describe("isSameClub (#625)", () => {
    it.each([
      ["same club", "c1", "c1", true],
      ["another club", "c1", "c2", false],
      ["two accounts without club", null, null, false],
    ])("%s", (_case, account, member, expected) => {
      expect(isSameClub({ clubId: account }, { clubId: member })).toBe(
        expected,
      );
    });
  });

  describe("clubMembersScopeOf (#749)", () => {
    it("scopes an account to the members linked to its club", () => {
      expect(clubMembersScopeOf({ clubId: "c1" })).toEqual({
        clubId: "c1",
        members: { clubId: "c1" },
      });
    });

    it("scopes nobody for an account without club", () => {
      expect(clubMembersScopeOf({ clubId: null })).toBeNull();
    });
  });
});

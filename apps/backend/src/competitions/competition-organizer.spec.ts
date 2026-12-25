import { PrismaClient } from "@prisma/client";
import { DeepMockProxy, mockDeep } from "jest-mock-extended";
import {
  clubManagersOfClubWhere,
  clubMembersScopeOf,
  findClubIdByName,
  isOrganizedBy,
  matchClubByName,
  organizedByClubWhere,
  organizerActorOf,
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

  describe("organizerActorOf (#625)", () => {
    it("uses the club id, never a name, for a linked account", async () => {
      await expect(
        organizerActorOf(prisma, {
          clubId: "c1",
          clubName: "Stale copy",
        }),
      ).resolves.toEqual({ clubId: "c1" });
      expect(prisma.club.findMany).not.toHaveBeenCalled();
    });

    it("resolves a legacy account to the one active club its name designates", async () => {
      prisma.club.findMany.mockResolvedValue([{ id: "c7" }] as never);
      prisma.club.findFirst.mockResolvedValue({ id: "c7" } as never);
      await expect(
        organizerActorOf(prisma, { clubId: null, clubName: " Club A " }),
      ).resolves.toEqual({ clubId: "c7" });
      expect(prisma.club.findFirst).toHaveBeenCalledWith({
        where: { id: "c7", disabledAt: null },
        select: { id: true },
      });
    });

    it("leaves a legacy account of a disabled club without id", async () => {
      prisma.club.findMany.mockResolvedValue([{ id: "c7" }] as never);
      prisma.club.findFirst.mockResolvedValue(null);
      await expect(
        organizerActorOf(prisma, { clubId: null, clubName: "Club A" }),
      ).resolves.toEqual({ clubId: null });
    });

    it("leaves a legacy account with an ambiguous or unknown name without id", async () => {
      prisma.club.findMany.mockResolvedValueOnce([
        { id: "c1" },
        { id: "c2" },
      ] as never);
      await expect(
        organizerActorOf(prisma, { clubId: null, clubName: "Club X" }),
      ).resolves.toEqual({ clubId: null });

      prisma.club.findMany.mockResolvedValueOnce([]);
      await expect(
        organizerActorOf(prisma, { clubId: null, clubName: "Inconnu" }),
      ).resolves.toEqual({ clubId: null });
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

  describe("clubManagersOfClubWhere (#625)", () => {
    it("addresses linked managers and legacy accounts named after a unique club", async () => {
      prisma.club.findMany.mockResolvedValue([{ id: "c1" }] as never);
      await expect(
        clubManagersOfClubWhere(prisma, { id: "c1", name: " Club_A " }),
      ).resolves.toEqual({
        OR: [
          { clubId: "c1" },
          {
            clubId: null,
            clubName: { equals: "Club\\_A", mode: "insensitive" },
          },
        ],
      });
    });

    it("addresses linked managers only when a homonym club exists", async () => {
      prisma.club.findMany.mockResolvedValue([
        { id: "c1" },
        { id: "c2" },
      ] as never);
      await expect(
        clubManagersOfClubWhere(prisma, { id: "c1", name: "Club X" }),
      ).resolves.toEqual({ clubId: "c1" });
    });
  });

  describe("clubMembersScopeOf (#749)", () => {
    it("scopes a linked account to its club id, without any name lookup", async () => {
      await expect(
        clubMembersScopeOf(prisma, { clubId: "c1", clubName: "Club A" }),
      ).resolves.toEqual({ clubId: "c1", members: { clubId: "c1" } });
      expect(prisma.club.findMany).not.toHaveBeenCalled();
    });

    it("scopes a legacy account to the one active club its name designates", async () => {
      prisma.club.findMany.mockResolvedValue([{ id: "c1" }] as never);
      prisma.club.findFirst.mockResolvedValue({ id: "c1" } as never);
      await expect(
        clubMembersScopeOf(prisma, { clubId: null, clubName: " Club_A " }),
      ).resolves.toEqual({
        clubId: "c1",
        members: {
          OR: [
            { clubId: "c1" },
            {
              clubId: null,
              clubName: { equals: "Club\\_A", mode: "insensitive" },
            },
          ],
        },
      });
      expect(prisma.club.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: "c1", disabledAt: null } }),
      );
    });

    it("scopes nobody when the legacy name designates homonym clubs", async () => {
      prisma.club.findMany.mockResolvedValue([
        { id: "c1" },
        { id: "c2" },
      ] as never);
      await expect(
        clubMembersScopeOf(prisma, { clubId: null, clubName: "Club A" }),
      ).resolves.toBeNull();
    });

    it("scopes nobody when the legacy name designates a disabled club", async () => {
      prisma.club.findMany.mockResolvedValue([{ id: "c1" }] as never);
      prisma.club.findFirst.mockResolvedValue(null);
      await expect(
        clubMembersScopeOf(prisma, { clubId: null, clubName: "Club A" }),
      ).resolves.toBeNull();
    });

    it.each([null, "", "  "])(
      "scopes nobody for a legacy account without a name (%p), without lookup",
      async (clubName) => {
        await expect(
          clubMembersScopeOf(prisma, { clubId: null, clubName }),
        ).resolves.toBeNull();
        expect(prisma.club.findMany).not.toHaveBeenCalled();
      },
    );
  });
});

// apps/backend/src/clubs/clubs.service.spec.ts
import { BadRequestException, NotFoundException } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { PrismaClient, UserRole } from "@prisma/client";
import { DeepMockProxy, mockDeep } from "jest-mock-extended";
import { PrismaService } from "../prisma/prisma.service";
import {
  CLUB_ACCOUNT_WITHOUT_CLUB_MESSAGE,
  ClubsService,
} from "./clubs.service";

type MockPrisma = DeepMockProxy<PrismaClient>;

const clubAccount = (overrides: Record<string, unknown> = {}) =>
  ({
    role: UserRole.CLUB,
    extraRoles: [],
    clubId: null,
    clubName: null,
    club: null,
    ...overrides,
  }) as never;

describe("ClubsService", () => {
  let service: ClubsService;
  let prisma: MockPrisma;

  beforeEach(async () => {
    prisma = mockDeep<PrismaClient>();
    const module = await Test.createTestingModule({
      providers: [ClubsService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = module.get<ClubsService>(ClubsService);
    jest.clearAllMocks();
  });

  describe("getClubIdForOrganizer", () => {
    it("throws NotFoundException when user not found", async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      await expect(service.getClubIdForOrganizer("unknown")).rejects.toThrow(
        NotFoundException,
      );
    });

    it("throws BadRequestException when user role is not CLUB", async () => {
      prisma.user.findUnique.mockResolvedValue(
        clubAccount({ role: UserRole.LICENSEE }),
      );
      await expect(service.getClubIdForOrganizer("user-1")).rejects.toThrow(
        "Only club role can manage club data",
      );
    });

    it("uses the caller's message for a non-club account", async () => {
      prisma.user.findUnique.mockResolvedValue(
        clubAccount({ role: UserRole.LICENSEE }),
      );
      await expect(
        service.getClubIdForOrganizer("user-1", "Only organizers can X"),
      ).rejects.toThrow("Only organizers can X");
    });

    it("accepts a licensee whose CLUB role is an extra role", async () => {
      prisma.user.findUnique.mockResolvedValue(
        clubAccount({
          role: UserRole.LICENSEE,
          extraRoles: [UserRole.CLUB],
          clubId: "c1",
          clubName: "Club A",
          club: { disabledAt: null },
        }),
      );
      await expect(service.getClubIdForOrganizer("u1")).resolves.toBe("c1");
    });

    it("refuses an extra CLUB role while the club is disabled", async () => {
      prisma.user.findUnique.mockResolvedValue(
        clubAccount({
          role: UserRole.LICENSEE,
          extraRoles: [UserRole.CLUB],
          clubId: "c1",
          clubName: "Club A",
          club: { disabledAt: new Date() },
        }),
      );
      await expect(service.getClubIdForOrganizer("u1")).rejects.toThrow(
        "Only club role can manage club data",
      );
    });

    it("returns the linked clubId without any name lookup", async () => {
      prisma.user.findUnique.mockResolvedValue(
        clubAccount({ clubId: "club-1", clubName: "Stale Name" }),
      );
      await expect(service.getClubIdForOrganizer("user-1")).resolves.toBe(
        "club-1",
      );
      expect(prisma.club.findMany).not.toHaveBeenCalled();
    });

    it("refuses an account without link, whatever name it carries (#625)", async () => {
      prisma.user.findUnique.mockResolvedValue(
        clubAccount({ clubName: "Club A" }),
      );
      await expect(service.getClubIdForOrganizer("user-1")).rejects.toThrow(
        new BadRequestException(CLUB_ACCOUNT_WITHOUT_CLUB_MESSAGE),
      );
      expect(prisma.club.findMany).not.toHaveBeenCalled();
    });
  });
});

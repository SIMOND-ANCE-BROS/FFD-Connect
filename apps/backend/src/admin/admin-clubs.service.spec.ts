import { storeReviewClubMessage } from "../auth/store-review/store-review-protection";
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { Test } from "@nestjs/testing";
import {
  ClubRegistrationMode,
  PaymentProvider,
  Prisma,
  UserRole,
} from "@prisma/client";
import {
  createMockPrismaService,
  MockPrismaService,
} from "../../test/mocks/prisma.mock";
import { PrismaService } from "../prisma/prisma.service";
import { AdminAuditService } from "./admin-audit.service";
import { AdminClubsQueryService } from "./admin-clubs.query-service";
import { AdminClubsService } from "./admin-clubs.service";

const current = {
  id: "c1",
  name: "Club A",
  registrationMode: ClubRegistrationMode.MEMBERS_AUTO_CONFIRM,
};

describe("AdminClubsService", () => {
  let service: AdminClubsService;
  let prisma: MockPrismaService;
  let audit: { record: jest.Mock };
  let query: { detail: jest.Mock };

  beforeEach(async () => {
    prisma = createMockPrismaService();
    prisma.$transaction.mockImplementation(((fn: (tx: unknown) => unknown) =>
      fn(prisma)) as never);
    prisma.club.update.mockResolvedValue({} as never);
    prisma.user.count.mockResolvedValue(0);
    prisma.competition.count.mockResolvedValue(0);
    prisma.partnership.count.mockResolvedValue(0);
    prisma.soloTeam.count.mockResolvedValue(0);
    audit = { record: jest.fn() };
    query = { detail: jest.fn().mockResolvedValue({ id: "c1" }) };
    const moduleRef = await Test.createTestingModule({
      providers: [
        AdminClubsService,
        { provide: PrismaService, useValue: prisma },
        { provide: AdminAuditService, useValue: audit },
        { provide: AdminClubsQueryService, useValue: query },
      ],
    }).compile();
    service = moduleRef.get(AdminClubsService);
  });

  describe("create", () => {
    beforeEach(() => {
      prisma.club.findFirst.mockResolvedValue(null);
      prisma.club.create.mockResolvedValue({ id: "c-new" } as never);
      prisma.club.findMany.mockResolvedValue([{ id: "c-new" }] as never);
    });

    it("creates the club, audits CLUB_CREATE and returns the detail", async () => {
      query.detail.mockResolvedValue({ id: "c-new", name: "Club Neuf" });
      await expect(
        service.create("admin-1", {
          name: " Club Neuf ",
          registrationMode: ClubRegistrationMode.CLUB_ONLY,
        }),
      ).resolves.toEqual({ id: "c-new", name: "Club Neuf" });

      expect(prisma.club.findFirst).toHaveBeenCalledWith({
        where: { name: { equals: "Club Neuf", mode: "insensitive" } },
        select: { id: true, name: true },
      });
      expect(prisma.club.create).toHaveBeenCalledWith({
        data: {
          name: "Club Neuf",
          registrationMode: ClubRegistrationMode.CLUB_ONLY,
        },
        select: { id: true },
      });
      expect(audit.record).toHaveBeenCalledWith(prisma, {
        actorId: "admin-1",
        action: "CLUB_CREATE",
        targetType: "CLUB",
        targetId: "c-new",
        after: {
          name: "Club Neuf",
          registrationMode: ClubRegistrationMode.CLUB_ONLY,
        },
      });
      expect(query.detail).toHaveBeenCalledWith("c-new");
    });

    it("links the competitions already labelled with its name (#625)", async () => {
      await service.create("admin-1", { name: " Club_Neuf " });
      expect(prisma.competition.updateMany).toHaveBeenCalledWith({
        where: {
          organizerClubId: null,
          organizer: { equals: "Club\\_Neuf", mode: "insensitive" },
        },
        data: { organizerClubId: "c-new" },
      });
    });

    it("links the accounts already carrying its name (#625)", async () => {
      // Name free, then the new club read back as active.
      prisma.club.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: "c-new" } as never);
      await service.create("admin-1", { name: " Club_Neuf " });
      expect(prisma.user.updateMany).toHaveBeenCalledWith({
        where: {
          clubId: null,
          clubName: { equals: "Club\\_Neuf", mode: "insensitive" },
        },
        data: { clubId: "c-new" },
      });
    });

    it("defaults the registration mode when none is given", async () => {
      await service.create("admin-1", { name: "Club Neuf" });
      expect(prisma.club.create).toHaveBeenCalledWith({
        data: {
          name: "Club Neuf",
          registrationMode: ClubRegistrationMode.MEMBERS_AUTO_CONFIRM,
        },
        select: { id: true },
      });
    });

    it("409s on a name that exists in another case, writing nothing", async () => {
      prisma.club.findFirst.mockResolvedValue({
        id: "c1",
        name: "Club A",
      } as never);
      await expect(
        service.create("admin-1", { name: "club a" }),
      ).rejects.toMatchObject({
        response: {
          message: "Un club porte déjà ce nom",
          existingClubId: "c1",
        },
      });
      expect(prisma.club.create).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it("409s when it loses a race on the unique name", async () => {
      prisma.club.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError("dup", {
          code: "P2002",
          clientVersion: "x",
        }),
      );
      await expect(
        service.create("admin-1", { name: "Club A" }),
      ).rejects.toThrow(new ConflictException("Un club porte déjà ce nom"));
    });

    it("rethrows any other failure", async () => {
      prisma.club.create.mockRejectedValue(new Error("boom"));
      await expect(
        service.create("admin-1", { name: "Club A" }),
      ).rejects.toThrow("boom");
    });
  });

  describe("update", () => {
    beforeEach(() => {
      prisma.club.findUnique.mockResolvedValueOnce(current as never);
      prisma.club.findFirst.mockResolvedValue(null); // name is free
      prisma.competition.findFirst.mockResolvedValue(null); // no FFD competition
      // Old name held by this club only (no homonym).
      prisma.club.findMany.mockResolvedValue([{ id: "c1" }] as never);
    });

    it("renames, rewrites every copy of the name, and audits the diff", async () => {
      await expect(
        service.update("admin-1", "c1", { name: " Club Z " }),
      ).resolves.toEqual({
        id: "c1",
      });

      expect(prisma.club.update).toHaveBeenCalledWith({
        where: { id: "c1" },
        data: { name: "Club Z" },
        select: { id: true },
      });
      const sameName = { equals: "Club A", mode: "insensitive" };
      expect(prisma.user.updateMany).toHaveBeenCalledWith({
        where: {
          OR: [{ clubId: "c1" }, { clubId: null, clubName: sameName }],
        },
        data: { clubName: "Club Z" },
      });
      expect(prisma.license.updateMany).toHaveBeenCalledWith({
        where: { clubName: sameName },
        data: { clubName: "Club Z" },
      });
      // Label of the club's linked competitions…
      expect(prisma.competition.updateMany).toHaveBeenCalledWith({
        where: { organizerClubId: "c1" },
        data: { organizer: "Club Z" },
      });
      // …and its unlinked ones (unambiguous old name), linked explicitly.
      expect(prisma.club.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { name: { equals: "Club A", mode: "insensitive" } },
        }),
      );
      expect(prisma.competition.updateMany).toHaveBeenCalledWith({
        where: { organizerClubId: null, organizer: sameName },
        data: { organizer: "Club Z", organizerClubId: "c1" },
      });
      const organisedByC1 = {
        OR: [
          { organizerClubId: "c1" },
          { organizerClubId: null, organizer: sameName },
        ],
      };
      expect(prisma.club.findFirst).toHaveBeenCalledWith({
        where: {
          name: { equals: "Club Z", mode: "insensitive" },
          id: { not: "c1" },
        },
        select: { id: true, name: true },
      });
      expect(prisma.competition.findFirst).toHaveBeenCalledWith({
        where: { ...organisedByC1, ffdId: { not: null } },
        select: { id: true },
      });
      expect(audit.record).toHaveBeenCalledWith(prisma, {
        actorId: "admin-1",
        action: "CLUB_UPDATE",
        targetType: "CLUB",
        targetId: "c1",
        before: { name: "Club A" },
        after: { name: "Club Z" },
      });
    });

    it("409s a rename while unlinked competitions carry a homonym-shared name, changing nothing (#408)", async () => {
      // "Club A" and "club a" both exist: the old name is ambiguous.
      prisma.club.findMany.mockResolvedValue([
        { id: "c1" },
        { id: "c2" },
      ] as never);
      prisma.competition.findMany.mockResolvedValue([
        { id: "k1" },
        { id: "k2" },
      ] as never);

      const err = await service
        .update("admin-1", "c1", { name: "Club Z" })
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(ConflictException);
      expect((err as ConflictException).getResponse()).toEqual(
        expect.objectContaining({ competitionIds: ["k1", "k2"] }),
      );
      expect(prisma.competition.findMany).toHaveBeenCalledWith({
        where: {
          organizerClubId: null,
          organizer: { equals: "Club A", mode: "insensitive" },
        },
        select: { id: true },
        orderBy: { id: "asc" },
        take: 20,
      });
      expect(prisma.club.update).not.toHaveBeenCalled();
      expect(prisma.competition.updateMany).not.toHaveBeenCalled();
    });

    it("never attaches a homonym's competition to the renamed club (#408)", async () => {
      // Ambiguous old name, but no unlinked row carries it: rename allowed.
      prisma.club.findMany.mockResolvedValue([
        { id: "c1" },
        { id: "c2" },
      ] as never);
      prisma.competition.findMany.mockResolvedValue([]);

      await service.update("admin-1", "c1", { name: "Club Z" });

      // The label of its linked rows, then the rows named after « Club Z »;
      // never those of the ambiguous old name.
      expect(prisma.competition.updateMany).toHaveBeenCalledTimes(2);
      expect(prisma.competition.updateMany).toHaveBeenCalledWith({
        where: {
          organizerClubId: null,
          organizer: { equals: "Club Z", mode: "insensitive" },
        },
        data: { organizerClubId: "c1" },
      });
      expect(prisma.competition.updateMany).toHaveBeenCalledWith({
        where: { organizerClubId: "c1" },
        data: { organizer: "Club Z" },
      });
    });

    it("changes the registration mode without any cascade", async () => {
      await service.update("admin-1", "c1", {
        registrationMode: ClubRegistrationMode.CLUB_ONLY,
      });
      expect(prisma.club.update.mock.calls[0][0].data).toEqual({
        registrationMode: ClubRegistrationMode.CLUB_ONLY,
      });
      expect(prisma.user.updateMany).not.toHaveBeenCalled();
      expect(prisma.license.updateMany).not.toHaveBeenCalled();
      expect(prisma.competition.updateMany).not.toHaveBeenCalled();
      expect(prisma.competition.findFirst).not.toHaveBeenCalled();
    });

    it("sets the payment connector of a club that never chose one (#388), audited", async () => {
      // `current` has no paymentProvider: a NULL column (read as HelloAsso).
      await service.update("admin-1", "c1", {
        paymentProvider: PaymentProvider.HELLOASSO,
      });
      expect(prisma.club.update.mock.calls[0][0].data).toEqual({
        paymentProvider: PaymentProvider.HELLOASSO,
      });
      expect(audit.record).toHaveBeenCalled();
      expect(prisma.user.updateMany).not.toHaveBeenCalled();
    });

    it("writes nothing when the payment connector is unchanged (#388)", async () => {
      prisma.club.findUnique.mockReset();
      prisma.club.findUnique.mockResolvedValueOnce({
        ...current,
        paymentProvider: PaymentProvider.HELLOASSO,
      } as never);
      await service.update("admin-1", "c1", {
        paymentProvider: PaymentProvider.HELLOASSO,
      });
      expect(prisma.club.update).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it("changes the mode even when the club organises FFD-synced competitions", async () => {
      prisma.competition.findFirst.mockResolvedValue({ id: "comp-1" } as never);
      await service.update("admin-1", "c1", {
        registrationMode: ClubRegistrationMode.CLUB_ONLY,
      });
      expect(prisma.club.update).toHaveBeenCalled();
    });

    it("409s on a rename when the club organises an FFD-synced competition, changing nothing", async () => {
      prisma.competition.findFirst.mockResolvedValue({ id: "comp-1" } as never);
      await expect(
        service.update("admin-1", "c1", {
          name: "Club Z",
          registrationMode: ClubRegistrationMode.CLUB_ONLY,
        }),
      ).rejects.toMatchObject({
        status: 409,
        response: {
          message:
            "Ce club organise des compétitions synchronisées avec la FFD : son nom ne peut pas être changé ici (la synchronisation rétablirait l'ancien nom).",
        },
      });
      expect(prisma.club.update).not.toHaveBeenCalled();
      expect(prisma.user.updateMany).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it("allows a case-only rename of the same club", async () => {
      await service.update("admin-1", "c1", { name: "CLUB A" });
      expect(prisma.club.update.mock.calls[0][0].data).toEqual({
        name: "CLUB A",
      });
    });

    it("writes and audits nothing when the values are unchanged", async () => {
      await service.update("admin-1", "c1", { name: "Club A" });
      expect(prisma.club.update).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
      expect(query.detail).toHaveBeenCalledWith("c1");
    });

    it("409s with the clashing club id when the new name is taken, changing nothing", async () => {
      prisma.club.findFirst.mockResolvedValue({
        id: "c2",
        name: "Club B",
      } as never);

      await expect(
        service.update("admin-1", "c1", { name: "Club B" }),
      ).rejects.toMatchObject({
        status: 409,
        response: {
          message: "Un club porte déjà ce nom",
          existingClubId: "c2",
        },
      });
      expect(prisma.club.update).not.toHaveBeenCalled();
      expect(prisma.user.updateMany).not.toHaveBeenCalled();
    });

    it("maps a concurrent rename (P2002) to the same 409", async () => {
      prisma.club.update.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError("dup", {
          code: "P2002",
          clientVersion: "x",
          meta: { target: ["name"] },
        }),
      );
      await expect(
        service.update("admin-1", "c1", { name: "Club Z" }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it("404s on an unknown club", async () => {
      prisma.club.findUnique.mockReset().mockResolvedValue(null);
      await expect(
        service.update("admin-1", "nope", { name: "X Y" }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe("setStatus", () => {
    it("deactivates, revokes the sessions of the club's CLUB accounts only, and audits", async () => {
      prisma.club.findUnique.mockResolvedValue({
        id: "c1",
        disabledAt: null,
      } as never);

      await service.setStatus("admin-1", "c1", false);

      expect(prisma.club.update).toHaveBeenCalledWith({
        where: { id: "c1" },
        data: { disabledAt: expect.any(Date) as unknown },
        select: { id: true },
      });
      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { revoked: false, user: { clubId: "c1", role: UserRole.CLUB } },
        data: { revoked: true, revokedAt: expect.any(Date) as unknown },
      });
      // #301: same scope for the push devices, licensees keep theirs.
      expect(prisma.deviceToken.deleteMany).toHaveBeenCalledWith({
        where: { user: { clubId: "c1", role: UserRole.CLUB } },
      });
      expect(audit.record).toHaveBeenCalledWith(prisma, {
        actorId: "admin-1",
        action: "CLUB_DISABLE",
        targetType: "CLUB",
        targetId: "c1",
      });
    });

    it("locks the club row, then its CLUB accounts, before disabling the club (#884, #900)", async () => {
      prisma.club.findUnique.mockResolvedValue({
        id: "c1",
        disabledAt: null,
      } as never);

      await service.setStatus("admin-1", "c1", false);

      expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
      const [[clubLock], [userLock]] = prisma.$queryRaw.mock
        .calls as unknown as [[Prisma.Sql], [Prisma.Sql]];
      // Same order as a rename (club, then users): no deadlock (#900).
      expect(clubLock.sql).toBe(
        `SELECT id FROM "Club" WHERE id = ? FOR NO KEY UPDATE`,
      );
      expect(clubLock.values).toEqual(["c1"]);
      expect(userLock.sql).toBe(
        `SELECT id FROM "User" WHERE "clubId" = ? AND role = 'CLUB' ORDER BY id FOR UPDATE`,
      );
      expect(userLock.values).toEqual(["c1"]);
      const [clubLockOrder, userLockOrder] =
        prisma.$queryRaw.mock.invocationCallOrder;
      expect(clubLockOrder).toBeLessThan(
        prisma.club.findUnique.mock.invocationCallOrder[0],
      );
      expect(userLockOrder).toBeLessThan(
        prisma.club.update.mock.invocationCallOrder[0],
      );
      expect(userLockOrder).toBeLessThan(
        prisma.refreshToken.updateMany.mock.invocationCallOrder[0],
      );
    });

    it("reactivates without touching sessions", async () => {
      prisma.club.findMany.mockResolvedValue([{ id: "c1" }] as never);
      prisma.club.findUnique.mockResolvedValue({
        id: "c1",
        name: "Club A",
        disabledAt: new Date(),
      } as never);
      await service.setStatus("admin-1", "c1", true);
      expect(prisma.club.update.mock.calls[0][0].data).toEqual({
        disabledAt: null,
      });
      expect(prisma.refreshToken.updateMany).not.toHaveBeenCalled();
      expect(prisma.deviceToken.deleteMany).not.toHaveBeenCalled();
      // The club row only: the accounts are left alone.
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
      expect(audit.record).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({ action: "CLUB_ENABLE" }),
      );
    });

    it("is idempotent", async () => {
      prisma.club.findUnique.mockResolvedValue({
        id: "c1",
        disabledAt: new Date(),
      } as never);
      await service.setStatus("admin-1", "c1", false);
      expect(prisma.club.update).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it("404s on an unknown club", async () => {
      prisma.club.findUnique.mockResolvedValue(null);
      await expect(
        service.setStatus("admin-1", "nope", false),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it("refuses to disable the store-review club, writing nothing", async () => {
      prisma.club.findUnique.mockResolvedValue({
        id: "c1",
        disabledAt: null,
        isStoreReview: true,
      } as never);
      await expect(service.setStatus("admin-1", "c1", false)).rejects.toThrow(
        new ForbiddenException(storeReviewClubMessage("disable")),
      );
      expect(prisma.club.update).not.toHaveBeenCalled();
      expect(prisma.refreshToken.updateMany).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  describe("delete", () => {
    beforeEach(() => {
      prisma.club.findUnique.mockResolvedValue({
        id: "c1",
        name: "Club A",
      } as never);
      // Nobody else carries the name.
      prisma.club.findMany.mockResolvedValue([]);
    });

    it("links the accounts of a homonym left alone with the name (#625)", async () => {
      prisma.club.findMany.mockResolvedValue([{ id: "c2" }] as never);
      prisma.club.findFirst.mockResolvedValue({ id: "c2" } as never);
      await service.delete("admin-1", "c1");
      expect(prisma.user.updateMany).toHaveBeenCalledWith({
        where: {
          clubId: null,
          clubName: { equals: "Club A", mode: "insensitive" },
        },
        data: { clubId: "c2" },
      });
    });

    it("locks the club row before counting what points at it", async () => {
      await service.delete("admin-1", "c1");
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
      const [sql] = prisma.$queryRaw.mock.calls[0] as unknown as [Prisma.Sql];
      expect(sql.sql).toBe('SELECT id FROM "Club" WHERE id = ? FOR UPDATE');
      expect(sql.values).toEqual(["c1"]);
      expect(prisma.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
        prisma.user.count.mock.invocationCallOrder[0],
      );
    });

    it("deletes an empty club and audits its name", async () => {
      await service.delete("admin-1", "c1");
      expect(prisma.club.delete).toHaveBeenCalledWith({
        where: { id: "c1" },
        select: { id: true },
      });
      expect(audit.record).toHaveBeenCalledWith(prisma, {
        actorId: "admin-1",
        action: "CLUB_DELETE",
        targetType: "CLUB",
        targetId: "c1",
        before: { name: "Club A" },
      });
    });

    it("409s with every count when something still points at the club", async () => {
      prisma.user.count.mockResolvedValueOnce(2).mockResolvedValueOnce(1);
      prisma.partnership.count.mockResolvedValue(3);

      await expect(service.delete("admin-1", "c1")).rejects.toMatchObject({
        status: 409,
        response: {
          message: "Ce club n'est pas vide : désactivez-le plutôt.",
          memberCount: 2,
          clubAccountCount: 1,
          competitionCount: 0,
          partnershipCount: 3,
          soloTeamCount: 0,
        },
      });
      expect(prisma.club.delete).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it("404s on an unknown club", async () => {
      prisma.club.findUnique.mockResolvedValue(null);
      await expect(service.delete("admin-1", "nope")).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it("refuses to delete the store-review club before locking or counting", async () => {
      prisma.club.findUnique.mockResolvedValue({
        id: "c1",
        name: "Club Test FFD",
        isStoreReview: true,
      } as never);
      await expect(service.delete("admin-1", "c1")).rejects.toThrow(
        new ForbiddenException(
          "Ce club est utilisé pour les validations App Store / Google Play : il ne peut pas être supprimé.",
        ),
      );
      expect(prisma.$queryRaw).not.toHaveBeenCalled();
      expect(prisma.club.delete).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });
  });
});

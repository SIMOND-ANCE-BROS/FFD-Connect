// apps/backend/src/clubs/partnership.service.spec.ts
import { BadRequestException, NotFoundException } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import {
  ClubRegistrationMode,
  PartnershipManagementMode,
  PartnerRequestStatus,
  PartnershipStatus,
  PrismaClient,
  UserRole,
} from "@prisma/client";
import { DeepMockProxy, mockDeep } from "jest-mock-extended";
import { NotificationsService } from "../notifications/notifications.service";
import { PrismaService } from "../prisma/prisma.service";
import { ClubsService } from "./clubs.service";
import { PartnershipService } from "./partnership.service";

type MockPrisma = DeepMockProxy<PrismaClient>;

const mockNotifications = {
  createForUser: jest.fn().mockResolvedValue(undefined),
  // Deux chemins coexistent À DESSEIN (#38) : `sendToUsers` quand la
  // notification appelle une action ou annonce une décision subie,
  // `createManyForUsers` quand elle ne fait qu'informer — le téléphone ne
  // vibre alors pas, la cloche suffit.
  createManyForUsers: jest.fn().mockResolvedValue({ count: 0 }),
  sendToUser: jest.fn(),
  sendToUsers: jest.fn(),
};

const makeUser = (overrides: Record<string, unknown> = {}) => ({
  id: "user-1",
  role: UserRole.CLUB,
  clubId: "club-1",
  clubName: null,
  firstName: "Alice",
  lastName: "Martin",
  birthDate: new Date("1990-01-01"),
  ageGroup: null,
  category: null,
  competitionLevel: null,
  passportLevelLatin: null,
  passportLevelStandard: null,
  email: "alice@example.com",
  ...overrides,
});

const makeClub = (overrides: Record<string, unknown> = {}) => ({
  id: "club-1",
  name: "Test Club",
  helloAssoClientId: null,
  helloAssoClientSecret: null,
  helloAssoOrgSlug: null,
  registrationMode: ClubRegistrationMode.MEMBERS_AUTO_CONFIRM,
  ...overrides,
});

const makePartnership = (overrides: Record<string, unknown> = {}) => ({
  id: "partnership-1",
  clubId: "club-1",
  secondaryClubId: null,
  user1Id: "user-a",
  user2Id: "user-b",
  startDate: new Date("2024-01-01"),
  endDate: null,
  status: PartnershipStatus.ACTIVE,
  managementMode: PartnershipManagementMode.PRIMARY_ONLY,
  club: { id: "club-1", name: "Test Club" },
  secondaryClub: null,
  user1: { id: "user-a", firstName: "Alice", lastName: "Martin" },
  user2: { id: "user-b", firstName: "Bob", lastName: "Dupont" },
  ...overrides,
});

describe("PartnershipService", () => {
  let service: PartnershipService;
  let prisma: MockPrisma;
  let clubsService: jest.Mocked<Pick<ClubsService, "getClubIdForOrganizer">>;

  beforeEach(async () => {
    prisma = mockDeep<PrismaClient>();
    prisma.license.findMany.mockResolvedValue([]);
    // Interactive transaction: the callback runs on the same mock.
    prisma.$transaction.mockImplementation(
      (fn: (tx: typeof prisma) => Promise<unknown>) => fn(prisma),
    );
    clubsService = {
      getClubIdForOrganizer: jest.fn().mockResolvedValue("club-1"),
    };

    const module = await Test.createTestingModule({
      providers: [
        PartnershipService,
        { provide: PrismaService, useValue: prisma },
        { provide: ClubsService, useValue: clubsService },
        { provide: NotificationsService, useValue: mockNotifications },
      ],
    }).compile();

    service = module.get<PartnershipService>(PartnershipService);
    jest.clearAllMocks();
    mockNotifications.createForUser.mockResolvedValue(undefined);
    clubsService.getClubIdForOrganizer.mockResolvedValue("club-1");
    // Organiser fan-out (clubManagersOfClubWhere): the notified club's name
    // designates it alone unless a test says otherwise.
    prisma.club.findMany.mockImplementation(((args?: {
      where?: { name?: { equals?: string } };
    }) =>
      Promise.resolve(
        args?.where?.name?.equals === "Other Club"
          ? [{ id: "club-2" }]
          : [{ id: "club-1" }],
      )) as never);
  });

  describe("organiser fan-out (#743)", () => {
    const decide = async () => {
      prisma.partnership.findFirst.mockResolvedValue(
        makePartnership({
          status: PartnershipStatus.PENDING_SECOND_CLUB,
          secondaryClubId: "club-2",
          secondaryClub: { id: "club-2", name: "Other Club" },
        }) as never,
      );
      prisma.partnership.update.mockResolvedValue(
        makePartnership({ status: PartnershipStatus.ACTIVE }) as never,
      );
      prisma.user.findMany.mockResolvedValue([{ id: "org-1" }] as never);
      clubsService.getClubIdForOrganizer.mockResolvedValue("club-2");
      await service.validatePartnership("organizer-2", "partnership-1", true);
      return prisma.user.findMany.mock.calls[0][0];
    };

    it("targets the club's accounts and the legacy accounts named after it alone", async () => {
      const args = await decide();
      expect(args?.where).toEqual({
        AND: [
          expect.anything(),
          {
            OR: [
              { clubId: "club-1" },
              {
                clubId: null,
                clubName: { equals: "Test Club", mode: "insensitive" },
              },
            ],
          },
        ],
      });
    });

    it("never targets a CLUB account by name when a homonym club exists", async () => {
      prisma.club.findMany.mockResolvedValue([
        { id: "club-1" },
        { id: "club-homonym" },
      ] as never);
      const args = await decide();
      expect(args?.where).toEqual({
        AND: [expect.anything(), { clubId: "club-1" }],
      });
    });
  });

  // ----------------------------------------------------------------
  // createPartnership
  // ----------------------------------------------------------------
  describe("createPartnership", () => {
    const baseOrganizer = "organizer-1";

    it("throws BadRequestException when user1Id === user2Id", async () => {
      prisma.club.findUnique.mockResolvedValue(makeClub() as never);
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ clubId: "club-1" }) as never,
      );
      await expect(
        service.createPartnership(baseOrganizer, {
          user1Id: "same-id",
          user2Id: "same-id",
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it("throws BadRequestException when users do not belong to the club", async () => {
      prisma.club.findUnique.mockResolvedValue(makeClub() as never);
      prisma.user.findUnique
        .mockResolvedValueOnce(makeUser({ clubId: "other-club" }) as never)
        .mockResolvedValueOnce(makeUser({ clubId: "other-club" }) as never);
      await expect(
        service.createPartnership(baseOrganizer, {
          user1Id: "user-a",
          user2Id: "user-b",
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it("throws BadRequestException when active partnership already exists", async () => {
      prisma.club.findUnique.mockResolvedValue(makeClub() as never);
      prisma.user.findUnique
        .mockResolvedValueOnce(
          makeUser({ id: "user-a", clubId: "club-1" }) as never,
        )
        .mockResolvedValueOnce(
          makeUser({ id: "user-b", clubId: "club-1" }) as never,
        );
      prisma.partnership.findFirst.mockResolvedValue(
        makePartnership() as never,
      );
      await expect(
        service.createPartnership(baseOrganizer, {
          user1Id: "user-a",
          user2Id: "user-b",
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it("creates partnership with ACTIVE status for same-club couple", async () => {
      prisma.club.findUnique.mockResolvedValue(makeClub() as never);
      prisma.user.findUnique
        .mockResolvedValueOnce(
          makeUser({ id: "user-a", clubId: "club-1" }) as never,
        )
        .mockResolvedValueOnce(
          makeUser({ id: "user-b", clubId: "club-1" }) as never,
        );
      prisma.partnership.findFirst.mockResolvedValue(null);
      prisma.partnership.create.mockResolvedValue(makePartnership() as never);
      prisma.user.findMany.mockResolvedValue([]);

      const result = await service.createPartnership(baseOrganizer, {
        user1Id: "user-a",
        user2Id: "user-b",
      });

      expect(result.partnership).toBeDefined();
      expect(prisma.partnership.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: PartnershipStatus.ACTIVE }),
        }),
      );
    });

    it("creates partnership with PENDING_SECOND_CLUB status for inter-club couple", async () => {
      prisma.club.findUnique
        .mockResolvedValueOnce(makeClub() as never)
        .mockResolvedValueOnce({ id: "club-2", name: "Other Club" } as never);
      prisma.user.findUnique
        .mockResolvedValueOnce(
          makeUser({ id: "user-a", clubId: "club-1" }) as never,
        )
        .mockResolvedValueOnce(
          makeUser({ id: "user-b", clubId: "club-2" }) as never,
        );
      prisma.partnership.findFirst.mockResolvedValue(null);
      prisma.partnership.create.mockResolvedValue(
        makePartnership({
          secondaryClubId: "club-2",
          secondaryClub: { id: "club-2", name: "Other Club" },
          status: PartnershipStatus.PENDING_SECOND_CLUB,
        }) as never,
      );
      prisma.user.findMany.mockResolvedValue([]);

      const result = await service.createPartnership(baseOrganizer, {
        user1Id: "user-a",
        user2Id: "user-b",
        secondaryClubId: "club-2",
      });

      expect(result.partnership.status).toBe(
        PartnershipStatus.PENDING_SECOND_CLUB,
      );
    });

    it("throws BadRequestException when secondaryClubId equals the organizer's own clubId", async () => {
      prisma.club.findUnique.mockResolvedValue(makeClub() as never);
      prisma.user.findUnique
        .mockResolvedValueOnce(
          makeUser({ id: "user-a", clubId: "club-1" }) as never,
        )
        .mockResolvedValueOnce(
          makeUser({ id: "user-b", clubId: "club-1" }) as never,
        );
      await expect(
        service.createPartnership(baseOrganizer, {
          user1Id: "user-a",
          user2Id: "user-b",
          secondaryClubId: "club-1",
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  // ----------------------------------------------------------------
  // endPartnership
  // ----------------------------------------------------------------
  describe("createPartnershipForClub (#875)", () => {
    it("creates the couple for the given club without an organiser lookup", async () => {
      prisma.club.findUnique.mockResolvedValue(makeClub() as never);
      prisma.user.findUnique
        .mockResolvedValueOnce(
          makeUser({ id: "user-a", clubId: "club-1" }) as never,
        )
        .mockResolvedValueOnce(
          makeUser({ id: "user-b", clubId: "club-1" }) as never,
        );
      prisma.partnership.findFirst.mockResolvedValue(null);
      prisma.partnership.create.mockResolvedValue(makePartnership() as never);

      await service.createPartnershipForClub("club-1", {
        user1Id: "user-a",
        user2Id: "user-b",
      });

      expect(clubsService.getClubIdForOrganizer).not.toHaveBeenCalled();
      expect(prisma.partnership.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            clubId: "club-1",
            status: PartnershipStatus.ACTIVE,
          }),
        }),
      );
    });
  });

  it("links the couple request in the couple's own write (#875)", async () => {
    const tx = mockDeep<PrismaClient>();
    tx.club.findUnique.mockResolvedValue(makeClub() as never);
    tx.user.findUnique
      .mockResolvedValueOnce(
        makeUser({ id: "user-a", clubId: "club-1" }) as never,
      )
      .mockResolvedValueOnce(
        makeUser({ id: "user-b", clubId: "club-1" }) as never,
      );
    tx.partnership.findFirst.mockResolvedValue(null);
    tx.partnership.create.mockResolvedValue(makePartnership() as never);

    tx.license.findMany.mockResolvedValue([
      { userId: "user-b", number: "FFD-B" },
    ] as never);

    const result = await service.createPartnershipInTransaction(
      tx,
      "club-1",
      { user1Id: "user-a", user2Id: "user-b" },
      { partnerRequestId: "req-1" },
    );

    // Every read and the write go through the caller's transaction client.
    expect(prisma.partnership.create).not.toHaveBeenCalled();
    expect(tx.partnership.create.mock.calls[0][0].data).toEqual(
      expect.objectContaining({
        partnerRequests: { connect: { id: "req-1" } },
      }),
    );
    expect(typeof result.notifySecondClub).toBe("function");
    // The pair's other open requests, either way, end with the couple; one
    // the partner never answered is not turned into an acceptance.
    const OR = [
      { requesterId: "user-a", partnerId: "user-b" },
      { requesterId: "user-b", partnerId: "user-a" },
    ];
    expect(
      tx.partnerRequest.updateMany.mock.calls.map(([args]) => args),
    ).toEqual([
      {
        where: { OR, status: PartnerRequestStatus.PENDING_CLUB },
        data: {
          status: PartnerRequestStatus.ACCEPTED,
          clubRespondedAt: expect.any(Date),
          partnershipId: result.partnership.id,
        },
      },
      {
        where: {
          status: PartnerRequestStatus.PENDING_PARTNER,
          OR: [
            { OR },
            {
              requesterId: "user-a",
              partnerId: null,
              partnerLicenseNumber: "FFD-B",
            },
          ],
        },
        data: { status: PartnerRequestStatus.CANCELLED },
      },
    ]);
  });

  it("in a transaction, the second club is notified only when the caller asks (after commit)", async () => {
    const tx = mockDeep<PrismaClient>();
    tx.club.findUnique
      .mockResolvedValueOnce(makeClub() as never)
      .mockResolvedValueOnce({ id: "club-2", name: "Other Club" } as never);
    tx.user.findUnique
      .mockResolvedValueOnce(
        makeUser({ id: "user-a", clubId: "club-1" }) as never,
      )
      .mockResolvedValueOnce(
        makeUser({ id: "user-b", clubId: "club-2" }) as never,
      );
    tx.partnership.findFirst.mockResolvedValue(null);
    tx.partnership.create.mockResolvedValue(
      makePartnership({
        status: PartnershipStatus.PENDING_SECOND_CLUB,
        secondaryClubId: "club-2",
      }) as never,
    );
    prisma.user.findMany.mockResolvedValue([{ id: "org-2" }] as never);

    tx.license.findMany.mockResolvedValue([]);

    const result = await service.createPartnershipInTransaction(tx, "club-1", {
      user1Id: "user-a",
      user2Id: "user-b",
      secondaryClubId: "club-2",
    });
    expect(mockNotifications.sendToUsers).not.toHaveBeenCalled();

    await result.notifySecondClub();
    expect(mockNotifications.sendToUsers).toHaveBeenCalledTimes(1);
  });

  describe("notifyClubOrganizersForClub (#875)", () => {
    it("carries a couple request id instead of a partnership id", async () => {
      prisma.user.findMany.mockResolvedValue([{ id: "org-1" }] as never);

      await service.notifyClubOrganizersForClub(
        { id: "club-1", name: "Test Club" },
        {
          type: "partner_request_to_validate",
          title: "t",
          body: "b",
          partnerRequestId: "req-1",
          memberUserIds: ["user-a", "user-b"],
          push: true,
        },
      );

      expect(mockNotifications.sendToUsers).toHaveBeenCalledWith(
        ["org-1"],
        expect.anything(),
        "t",
        "b",
        {
          type: "partner_request_to_validate",
          partnerRequestId: "req-1",
          member1UserId: "user-a",
          member2UserId: "user-b",
        },
      );
    });
  });

  describe("endPartnership", () => {
    it("throws NotFoundException when partnership not found", async () => {
      prisma.partnership.findFirst.mockResolvedValue(null);
      await expect(
        service.endPartnership("organizer-1", "partnership-1", {
          endDate: "2024-06-01",
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it("throws BadRequestException when club has no management rights", async () => {
      prisma.partnership.findFirst.mockResolvedValue(
        makePartnership({
          managementMode: PartnershipManagementMode.PRIMARY_ONLY,
          club: { id: "club-1", name: "Test Club" },
          secondaryClub: { id: "club-2", name: "Other Club" },
        }) as never,
      );
      clubsService.getClubIdForOrganizer.mockResolvedValue("club-2");
      await expect(
        service.endPartnership("organizer-2", "partnership-1", {
          endDate: "2024-06-01",
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it("ends partnership successfully when primary club has PRIMARY_ONLY rights", async () => {
      prisma.partnership.findFirst.mockResolvedValue(
        makePartnership({
          managementMode: PartnershipManagementMode.PRIMARY_ONLY,
          club: { id: "club-1", name: "Test Club" },
          secondaryClub: null,
        }) as never,
      );
      const ended = makePartnership({
        endDate: new Date("2024-06-01"),
        club: { id: "club-1", name: "Test Club" },
        secondaryClub: null,
      });
      prisma.partnership.update.mockResolvedValue(ended as never);
      prisma.user.findMany.mockResolvedValue([]);

      const result = await service.endPartnership(
        "organizer-1",
        "partnership-1",
        { endDate: "2024-06-01" },
      );
      expect(result.endDate).toBeDefined();
    });
  });

  // ----------------------------------------------------------------
  // endPartnership — additional branches
  // ----------------------------------------------------------------
  describe("endPartnership — additional", () => {
    it("ends partnership when secondary club has BOTH rights", async () => {
      prisma.partnership.findFirst.mockResolvedValue(
        makePartnership({
          managementMode: PartnershipManagementMode.BOTH,
          club: { id: "club-1", name: "Test Club" },
          secondaryClub: { id: "club-2", name: "Other Club" },
        }) as never,
      );
      clubsService.getClubIdForOrganizer.mockResolvedValue("club-2");
      const ended = makePartnership({
        endDate: new Date("2024-06-01"),
        club: { id: "club-1", name: "Test Club" },
        secondaryClub: { id: "club-2", name: "Other Club" },
      });
      prisma.partnership.update.mockResolvedValue(ended as never);
      prisma.user.findMany.mockResolvedValue([{ id: "org-1" }] as never);
      mockNotifications.createForUser.mockResolvedValue(undefined);

      const result = await service.endPartnership(
        "organizer-2",
        "partnership-1",
        { endDate: "2024-06-01" },
      );
      expect(result.endDate).toBeDefined();
    });
  });

  // ----------------------------------------------------------------
  // Inter-club notifications: structural link to each member (#423)
  // ----------------------------------------------------------------
  describe("inter-club notifications (#423)", () => {
    const memberIds = { member1UserId: "user-a", member2UserId: "user-b" };

    it("creation: the request carries the members' ids, in label order", async () => {
      prisma.club.findUnique
        .mockResolvedValueOnce(makeClub() as never)
        .mockResolvedValueOnce({ id: "club-2", name: "Other Club" } as never);
      prisma.user.findUnique
        .mockResolvedValueOnce(
          makeUser({ id: "user-a", clubId: "club-1" }) as never,
        )
        .mockResolvedValueOnce(
          makeUser({ id: "user-b", clubId: "club-2" }) as never,
        );
      prisma.partnership.findFirst.mockResolvedValue(null);
      prisma.partnership.create.mockResolvedValue(
        makePartnership({
          secondaryClubId: "club-2",
          secondaryClub: { id: "club-2", name: "Other Club" },
          status: PartnershipStatus.PENDING_SECOND_CLUB,
        }) as never,
      );
      prisma.user.findMany.mockResolvedValue([{ id: "org-2" }] as never);

      await service.createPartnership("organizer-1", {
        user1Id: "user-a",
        user2Id: "user-b",
        secondaryClubId: "club-2",
      });

      expect(mockNotifications.sendToUsers).toHaveBeenCalledWith(
        ["org-2"],
        expect.anything(),
        "Nouveau couple inter-club à valider",
        expect.stringMatching(/^Alice Martin & Bob Dupont : /),
        {
          type: "partnership_interclub_request",
          partnershipId: "partnership-1",
          ...memberIds,
        },
      );
    });

    it("end: the information carries the members' ids", async () => {
      prisma.partnership.findFirst.mockResolvedValue(
        makePartnership({
          managementMode: PartnershipManagementMode.BOTH,
          secondaryClub: { id: "club-2", name: "Other Club" },
        }) as never,
      );
      prisma.partnership.update.mockResolvedValue(
        makePartnership({
          endDate: new Date("2024-06-01"),
          secondaryClub: { id: "club-2", name: "Other Club" },
        }) as never,
      );
      prisma.user.findMany.mockResolvedValue([{ id: "org-2" }] as never);

      await service.endPartnership("organizer-1", "partnership-1", {
        endDate: "2024-06-01",
      });

      expect(mockNotifications.createManyForUsers).toHaveBeenCalledWith(
        ["org-2"],
        expect.anything(),
        "Couple inter-club clôturé",
        "Alice Martin & Bob Dupont : le couple inter-club a été clôturé par l'autre club.",
        {
          type: "partnership_interclub_ended",
          partnershipId: "partnership-1",
          ...memberIds,
        },
      );
    });

    it("decision: the push carries the members' ids", async () => {
      prisma.partnership.findFirst.mockResolvedValue(
        makePartnership({
          status: PartnershipStatus.PENDING_SECOND_CLUB,
          secondaryClubId: "club-1",
          secondaryClub: { id: "club-1", name: "Test Club" },
        }) as never,
      );
      prisma.partnership.update.mockResolvedValue(makePartnership() as never);
      prisma.user.findMany.mockResolvedValue([{ id: "org-1" }] as never);

      await service.validatePartnership("organizer-1", "partnership-1", true);

      expect(mockNotifications.sendToUsers).toHaveBeenCalledWith(
        ["org-1"],
        expect.anything(),
        "Couple inter-club validé par le club partenaire",
        "Alice Martin & Bob Dupont : le club Test Club a validé le couple inter-club.",
        {
          type: "partnership_interclub_accepted",
          partnershipId: "partnership-1",
          ...memberIds,
        },
      );
    });
  });

  // ----------------------------------------------------------------
  // validatePartnership
  // ----------------------------------------------------------------
  describe("validatePartnership", () => {
    it("throws NotFoundException when pending partnership not found", async () => {
      prisma.partnership.findFirst.mockResolvedValue(null);
      await expect(
        service.validatePartnership("organizer-1", "partnership-1", true),
      ).rejects.toThrow(NotFoundException);
    });

    it("sets status to ACTIVE when accepted=true", async () => {
      const pending = makePartnership({
        status: PartnershipStatus.PENDING_SECOND_CLUB,
        secondaryClubId: "club-1",
        secondaryClub: { id: "club-1", name: "Test Club" },
      });
      prisma.partnership.findFirst.mockResolvedValue(pending as never);
      prisma.partnership.update.mockResolvedValue(
        makePartnership({ status: PartnershipStatus.ACTIVE }) as never,
      );
      prisma.user.findMany.mockResolvedValue([]);
      const result = await service.validatePartnership(
        "organizer-1",
        "partnership-1",
        true,
      );
      expect(prisma.partnership.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { status: PartnershipStatus.ACTIVE },
        }),
      );
      expect(result.status).toBe(PartnershipStatus.ACTIVE);
    });

    it("sets status to REJECTED when accepted=false", async () => {
      const pending = makePartnership({
        status: PartnershipStatus.PENDING_SECOND_CLUB,
        secondaryClubId: "club-1",
        secondaryClub: { id: "club-1", name: "Test Club" },
      });
      prisma.partnership.findFirst.mockResolvedValue(pending as never);
      prisma.partnership.update.mockResolvedValue(
        makePartnership({ status: PartnershipStatus.REJECTED }) as never,
      );
      prisma.user.findMany.mockResolvedValue([]);
      const result = await service.validatePartnership(
        "organizer-1",
        "partnership-1",
        false,
      );
      expect(prisma.partnership.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { status: PartnershipStatus.REJECTED },
        }),
      );
      expect(result.status).toBe(PartnershipStatus.REJECTED);
    });
  });
});

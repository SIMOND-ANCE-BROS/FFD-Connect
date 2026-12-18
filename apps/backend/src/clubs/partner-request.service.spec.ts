import {
  BadRequestException,
  ConflictException,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { Test } from "@nestjs/testing";
import {
  NotificationType,
  PartnerRequestStatus,
  PartnershipStatus,
  PrismaClient,
} from "@prisma/client";
import { DeepMockProxy, mockDeep } from "jest-mock-extended";
import { NotificationsService } from "../notifications/notifications.service";
import { PrismaService } from "../prisma/prisma.service";
import { ClubsService } from "./clubs.service";
import {
  MAX_OPEN_PARTNER_REQUESTS,
  PARTNER_REQUEST_COOLDOWN_DAYS,
  PartnerRequestService,
} from "./partner-request.service";
import { PartnershipService } from "./partnership.service";

const NOW = new Date("2026-12-17T10:00:00Z");

const created = (overrides: Record<string, unknown> = {}) => ({
  id: "req-1",
  partnerLicenseNumber: "FFD-2",
  status: PartnerRequestStatus.PENDING_PARTNER,
  createdAt: NOW,
  ...overrides,
});

describe("PartnerRequestService", () => {
  let service: PartnerRequestService;
  let prisma: DeepMockProxy<PrismaClient>;
  const notifications = { sendToUser: jest.fn() };
  const partnerships = {
    createPartnershipForClub: jest.fn(),
    notifyClubOrganizersForClub: jest.fn(),
  };
  const clubsService = { getClubIdForOrganizer: jest.fn() };

  beforeEach(async () => {
    prisma = mockDeep<PrismaClient>();
    const module = await Test.createTestingModule({
      providers: [
        PartnerRequestService,
        { provide: PrismaService, useValue: prisma },
        { provide: ClubsService, useValue: clubsService },
        { provide: PartnershipService, useValue: partnerships },
        { provide: NotificationsService, useValue: notifications },
      ],
    }).compile();
    service = module.get(PartnerRequestService);
    jest.clearAllMocks();
    clubsService.getClubIdForOrganizer.mockResolvedValue("club-1");
    notifications.sendToUser.mockResolvedValue({ sent: 1 });
  });

  describe("create", () => {
    beforeEach(() => {
      prisma.user.findUnique.mockResolvedValue({
        firstName: "Alice",
        lastName: "Martin",
        clubId: "club-1",
      } as never);
      prisma.partnerRequest.findMany.mockResolvedValue([]);
      prisma.partnerRequest.count.mockResolvedValue(0);
      prisma.partnerRequest.create.mockResolvedValue(created() as never);
    });

    it("answers without waiting for the partner's notification (no timing oracle)", async () => {
      prisma.user.findFirst.mockResolvedValue({
        id: "bob",
        clubId: "club-2",
      } as never);
      // Never settles: a slow push must not delay the answer.
      notifications.sendToUser.mockReturnValue(new Promise(() => undefined));

      await expect(service.create("alice", "FFD-2")).resolves.toEqual(
        created(),
      );
      expect(notifications.sendToUser).toHaveBeenCalledTimes(1);
    });

    it("answers normally when the notification fails, logging no name nor number", async () => {
      prisma.user.findFirst.mockResolvedValue({
        id: "bob",
        clubId: "club-2",
      } as never);
      notifications.sendToUser.mockRejectedValue(new Error("push down"));
      const warn = jest
        .spyOn(Logger.prototype, "warn")
        .mockImplementation(() => undefined);

      await expect(service.create("alice", "FFD-2")).resolves.toEqual(
        created(),
      );
      await new Promise((resolve) => setImmediate(resolve));

      expect(warn).toHaveBeenCalledTimes(1);
      const message = String(warn.mock.calls[0][0]);
      expect(message).toContain("req-1");
      expect(message).not.toMatch(/Alice|Martin|FFD-2|bob/);
      warn.mockRestore();
    });

    it("treats a partner without a club like an unknown number", async () => {
      prisma.user.findFirst.mockResolvedValue({
        id: "bob",
        clubId: null,
      } as never);

      const result = await service.create("alice", "FFD-2");

      expect(result).toEqual(created());
      expect(prisma.partnerRequest.create.mock.calls[0][0].data).toEqual(
        expect.objectContaining({ partnerId: null }),
      );
      expect(notifications.sendToUser).not.toHaveBeenCalled();
    });

    describe(`cooldown of ${PARTNER_REQUEST_COOLDOWN_DAYS} days after a decline or a cancel`, () => {
      beforeEach(() => {
        prisma.user.findFirst.mockResolvedValue({
          id: "bob",
          clubId: "club-2",
        } as never);
      });

      it.each([
        PartnerRequestStatus.DECLINED_BY_PARTNER,
        PartnerRequestStatus.CANCELLED,
      ])(
        "re-asking after %s: same answer, partner neither linked nor notified",
        async () => {
          // A recent declined/cancelled request to the same account exists.
          prisma.partnerRequest.count.mockResolvedValue(1);

          const result = await service.create("alice", "FFD-2");

          expect(result).toEqual(created());
          expect(prisma.partnerRequest.create.mock.calls[0][0].data).toEqual({
            requesterId: "alice",
            partnerId: null,
            partnerLicenseNumber: "FFD-2",
            clubId: "club-1",
          });
          expect(notifications.sendToUser).not.toHaveBeenCalled();
        },
      );

      it("looks for a decline or cancel of this pair within the cooldown", async () => {
        const before = Date.now();
        await service.create("alice", "FFD-2");

        const where = prisma.partnerRequest.count.mock.calls[0][0]?.where;
        expect(where).toEqual({
          requesterId: "alice",
          partnerId: "bob",
          status: {
            in: [
              PartnerRequestStatus.DECLINED_BY_PARTNER,
              PartnerRequestStatus.CANCELLED,
            ],
          },
          updatedAt: { gte: expect.any(Date) },
        });
        const since = (where?.updatedAt as { gte: Date }).gte.getTime();
        const cooldownMs = PARTNER_REQUEST_COOLDOWN_DAYS * 24 * 60 * 60 * 1000;
        expect(since).toBeGreaterThanOrEqual(before - cooldownMs);
        expect(since).toBeLessThanOrEqual(Date.now() - cooldownMs);
      });

      it("after the cooldown: the partner is notified again", async () => {
        // The old decline is older than the window: the count finds nothing.
        prisma.partnerRequest.count.mockResolvedValue(0);

        await service.create("alice", "FFD-2");

        expect(prisma.partnerRequest.create.mock.calls[0][0].data).toEqual(
          expect.objectContaining({ partnerId: "bob" }),
        );
        expect(notifications.sendToUser).toHaveBeenCalledTimes(1);
      });
    });

    it("gives the same answer whether the number designates an account or not", async () => {
      prisma.user.findFirst.mockResolvedValueOnce({
        id: "bob",
        clubId: "club-2",
      } as never);
      const found = await service.create("alice", " FFD-2 ");
      prisma.user.findFirst.mockResolvedValueOnce(null);
      const unknown = await service.create("alice", "FFD-2");

      expect(found).toEqual(unknown);
      expect(Object.keys(found).sort()).toEqual(
        ["createdAt", "id", "partnerLicenseNumber", "status"].sort(),
      );
      expect(prisma.partnerRequest.create.mock.calls[0][0].data).toEqual({
        requesterId: "alice",
        partnerId: "bob",
        partnerLicenseNumber: "FFD-2",
        clubId: "club-1",
      });
      expect(prisma.partnerRequest.create.mock.calls[1][0].data).toEqual(
        expect.objectContaining({ partnerId: null }),
      );
    });

    it("looks the number up among active licensee accounts only", async () => {
      prisma.user.findFirst.mockResolvedValue(null);
      await service.create("alice", "FFD-2");

      const where = prisma.user.findFirst.mock.calls[0][0]?.where;
      expect(where).toEqual({
        AND: [
          expect.anything(),
          { disabledAt: null, license: { is: { number: "FFD-2" } } },
        ],
      });
    });

    it("notifies the partner with the requester's name only, never the requester about the partner", async () => {
      prisma.user.findFirst.mockResolvedValue({
        id: "bob",
        clubId: "club-2",
      } as never);
      await service.create("alice", "FFD-2");

      expect(notifications.sendToUser).toHaveBeenCalledTimes(1);
      const [recipient, type, , body, data] =
        notifications.sendToUser.mock.calls[0];
      expect(recipient).toBe("bob");
      expect(type).toBe(NotificationType.CLUB_PARTNERSHIP);
      expect(body).toMatch(/^Alice Martin & vous : /);
      expect(data).toEqual({
        type: "partner_request_received",
        partnerRequestId: "req-1",
        member1UserId: "alice",
        member2UserId: "bob",
      });
    });

    it("notifies nobody when the number designates no account", async () => {
      prisma.user.findFirst.mockResolvedValue(null);
      await service.create("alice", "FFD-404");
      expect(notifications.sendToUser).not.toHaveBeenCalled();
    });

    it("refuses a request to oneself", async () => {
      prisma.user.findFirst.mockResolvedValue({
        id: "alice",
        clubId: "club-1",
      } as never);
      await expect(service.create("alice", "FFD-1")).rejects.toThrow(
        BadRequestException,
      );
      expect(prisma.partnerRequest.create).not.toHaveBeenCalled();
    });

    it("refuses a requester without a club", async () => {
      prisma.user.findUnique.mockResolvedValue({
        firstName: "Alice",
        lastName: "Martin",
        clubId: null,
      } as never);
      await expect(service.create("alice", "FFD-2")).rejects.toThrow(
        "rattaché à un club",
      );
    });

    it("returns the open request for the same number instead of a new one", async () => {
      prisma.user.findFirst.mockResolvedValue(null);
      prisma.partnerRequest.findMany.mockResolvedValue([
        { ...created({ id: "req-0" }), partnerId: null },
      ] as never);

      const result = await service.create("alice", "FFD-2");

      expect(result).toEqual(created({ id: "req-0" }));
      expect(prisma.partnerRequest.create).not.toHaveBeenCalled();
      expect(notifications.sendToUser).not.toHaveBeenCalled();
    });

    it("returns the open request for the same account typed differently", async () => {
      prisma.user.findFirst.mockResolvedValue({
        id: "bob",
        clubId: "club-2",
      } as never);
      prisma.partnerRequest.findMany.mockResolvedValue([
        {
          ...created({ id: "req-0", partnerLicenseNumber: "OLD-2" }),
          partnerId: "bob",
        },
      ] as never);

      const result = await service.create("alice", "FFD-2");

      expect(result.id).toBe("req-0");
      expect(result).not.toHaveProperty("partnerId");
      expect(prisma.partnerRequest.create).not.toHaveBeenCalled();
    });

    it(`caps the open requests at ${MAX_OPEN_PARTNER_REQUESTS}`, async () => {
      prisma.user.findFirst.mockResolvedValue(null);
      prisma.partnerRequest.findMany.mockResolvedValue(
        Array.from({ length: MAX_OPEN_PARTNER_REQUESTS }, (_, i) => ({
          ...created({ id: `req-${i}`, partnerLicenseNumber: `N-${i}` }),
          partnerId: null,
        })) as never,
      );

      await expect(service.create("alice", "FFD-2")).rejects.toThrow(
        BadRequestException,
      );
      expect(prisma.partnerRequest.create).not.toHaveBeenCalled();
      expect(prisma.partnerRequest.findMany.mock.calls[0][0]?.where).toEqual({
        requesterId: "alice",
        status: {
          in: [
            PartnerRequestStatus.PENDING_PARTNER,
            PartnerRequestStatus.PENDING_CLUB,
          ],
        },
      });
    });
  });

  describe("respond", () => {
    const pending = {
      id: "req-1",
      requesterId: "alice",
      partnerId: "bob",
      clubId: "club-1",
      status: PartnerRequestStatus.PENDING_PARTNER,
      requester: { firstName: "Alice", lastName: "Martin" },
      partner: { firstName: "Bob", lastName: "Dupont" },
      club: { id: "club-1", name: "Club A" },
    };

    it("is reserved to the designated partner, while waiting for them", async () => {
      prisma.partnerRequest.findFirst.mockResolvedValue(null);
      await expect(service.respond("eve", "req-1", true)).rejects.toThrow(
        NotFoundException,
      );
      expect(prisma.partnerRequest.findFirst.mock.calls[0][0]?.where).toEqual({
        id: "req-1",
        partnerId: "eve",
        status: PartnerRequestStatus.PENDING_PARTNER,
      });
      expect(prisma.partnerRequest.updateMany).not.toHaveBeenCalled();
    });

    it("accepting hands the request to the requester's club and tells the requester", async () => {
      prisma.partnerRequest.findFirst.mockResolvedValue(pending as never);
      prisma.partnerRequest.updateMany.mockResolvedValue({ count: 1 });

      const result = await service.respond("bob", "req-1", true);

      expect(result).toEqual({
        id: "req-1",
        status: PartnerRequestStatus.PENDING_CLUB,
      });
      expect(prisma.partnerRequest.updateMany).toHaveBeenCalledWith({
        where: { id: "req-1", status: PartnerRequestStatus.PENDING_PARTNER },
        data: {
          status: PartnerRequestStatus.PENDING_CLUB,
          partnerRespondedAt: expect.any(Date),
        },
      });
      const [recipient, , , body] = notifications.sendToUser.mock.calls[0];
      expect(recipient).toBe("alice");
      expect(body).toMatch(/^Bob Dupont & vous : /);
      expect(partnerships.notifyClubOrganizersForClub).toHaveBeenCalledWith(
        { id: "club-1", name: "Club A" },
        expect.objectContaining({
          type: "partner_request_to_validate",
          body: expect.stringMatching(/^Alice Martin & Bob Dupont : /),
          partnerRequestId: "req-1",
          memberUserIds: ["alice", "bob"],
          push: true,
        }),
      );
    });

    it("declining tells the requester without naming the partner, and not the club", async () => {
      prisma.partnerRequest.findFirst.mockResolvedValue(pending as never);
      prisma.partnerRequest.updateMany.mockResolvedValue({ count: 1 });

      const result = await service.respond("bob", "req-1", false);

      expect(result.status).toBe(PartnerRequestStatus.DECLINED_BY_PARTNER);
      const [recipient, , title, body, data] =
        notifications.sendToUser.mock.calls[0];
      expect(recipient).toBe("alice");
      expect(`${title} ${body} ${JSON.stringify(data)}`).not.toMatch(
        /Bob|Dupont|bob/,
      );
      expect(partnerships.notifyClubOrganizersForClub).not.toHaveBeenCalled();
    });

    it("refuses an answer already given meanwhile", async () => {
      prisma.partnerRequest.findFirst.mockResolvedValue(pending as never);
      prisma.partnerRequest.updateMany.mockResolvedValue({ count: 0 });
      await expect(service.respond("bob", "req-1", true)).rejects.toThrow(
        ConflictException,
      );
      expect(notifications.sendToUser).not.toHaveBeenCalled();
    });
  });

  describe("cancel", () => {
    it("is reserved to the requester, while the request is open", async () => {
      prisma.partnerRequest.updateMany.mockResolvedValue({ count: 1 });

      const result = await service.cancel("alice", "req-1");

      expect(result).toEqual({
        id: "req-1",
        status: PartnerRequestStatus.CANCELLED,
      });
      expect(prisma.partnerRequest.updateMany).toHaveBeenCalledWith({
        where: {
          id: "req-1",
          requesterId: "alice",
          status: {
            in: [
              PartnerRequestStatus.PENDING_PARTNER,
              PartnerRequestStatus.PENDING_CLUB,
            ],
          },
        },
        data: { status: PartnerRequestStatus.CANCELLED },
      });
    });

    it("404 for someone else's or a closed request", async () => {
      prisma.partnerRequest.updateMany.mockResolvedValue({ count: 0 });
      await expect(service.cancel("bob", "req-1")).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe("validate", () => {
    const awaitingClub = (partnerClubId: string | null = "club-1") => ({
      id: "req-1",
      requesterId: "alice",
      partnerId: "bob",
      requester: { firstName: "Alice", lastName: "Martin" },
      partner: { firstName: "Bob", lastName: "Dupont", clubId: partnerClubId },
      club: { id: "club-1", name: "Club A" },
    });

    beforeEach(() => {
      prisma.partnerRequest.updateMany.mockResolvedValue({ count: 1 });
    });

    it("only sees the PENDING_CLUB requests of the organiser's own club", async () => {
      prisma.partnerRequest.findFirst.mockResolvedValue(null);
      await expect(service.validate("org", "req-1", true)).rejects.toThrow(
        NotFoundException,
      );
      expect(prisma.partnerRequest.findFirst.mock.calls[0][0]?.where).toEqual({
        id: "req-1",
        clubId: "club-1",
        status: PartnerRequestStatus.PENDING_CLUB,
        // A club the requester has left can no longer validate it.
        requester: { clubId: "club-1" },
      });
    });

    it("creates a same-club couple and links it to the request", async () => {
      prisma.partnerRequest.findFirst.mockResolvedValue(
        awaitingClub() as never,
      );
      partnerships.createPartnershipForClub.mockResolvedValue({
        partnership: { id: "p-1", status: PartnershipStatus.ACTIVE },
      });

      const result = await service.validate("org", "req-1", true);

      // The link is written with the couple itself, not in a second query.
      expect(partnerships.createPartnershipForClub).toHaveBeenCalledWith(
        "club-1",
        { user1Id: "alice", user2Id: "bob" },
        { partnerRequestId: "req-1" },
      );
      expect(prisma.partnerRequest.update).not.toHaveBeenCalled();
      expect(result).toEqual({
        id: "req-1",
        status: PartnerRequestStatus.ACCEPTED,
        partnershipId: "p-1",
        partnershipStatus: PartnershipStatus.ACTIVE,
      });
      // Both dancers are told, each with the other one's name.
      const calls = notifications.sendToUser.mock.calls;
      expect(calls.map((c) => c[0])).toEqual(["alice", "bob"]);
      expect(calls[0][3]).toBe(
        "Bob Dupont & vous : couple validé par le club Club A.",
      );
      expect(calls[1][3]).toBe(
        "Alice Martin & vous : couple validé par le club Club A.",
      );
      expect(calls[0][4]).toEqual(
        expect.objectContaining({
          type: "partner_request_validated",
          partnershipId: "p-1",
        }),
      );
    });

    it("creates an inter-club couple when the partner is licensed elsewhere", async () => {
      prisma.partnerRequest.findFirst.mockResolvedValue(
        awaitingClub("club-2") as never,
      );
      partnerships.createPartnershipForClub.mockResolvedValue({
        partnership: {
          id: "p-1",
          status: PartnershipStatus.PENDING_SECOND_CLUB,
        },
      });

      const result = await service.validate("org", "req-1", true);

      expect(partnerships.createPartnershipForClub).toHaveBeenCalledWith(
        "club-1",
        { user1Id: "alice", user2Id: "bob", secondaryClubId: "club-2" },
        { partnerRequestId: "req-1" },
      );
      expect(result.partnershipStatus).toBe(
        PartnershipStatus.PENDING_SECOND_CLUB,
      );
      const calls = notifications.sendToUser.mock.calls;
      expect(calls[0][3]).toContain("Le club de votre partenaire doit encore");
      expect(calls[1][3]).toContain("Votre club doit encore le confirmer.");
    });

    it("refused: no couple, both dancers told", async () => {
      prisma.partnerRequest.findFirst.mockResolvedValue(
        awaitingClub() as never,
      );

      const result = await service.validate("org", "req-1", false);

      expect(result).toEqual({
        id: "req-1",
        status: PartnerRequestStatus.REJECTED_BY_CLUB,
        partnershipId: null,
        partnershipStatus: null,
      });
      expect(partnerships.createPartnershipForClub).not.toHaveBeenCalled();
      expect(notifications.sendToUser).toHaveBeenCalledTimes(2);
      expect(notifications.sendToUser.mock.calls[0][4]).toEqual(
        expect.objectContaining({ type: "partner_request_rejected_by_club" }),
      );
    });

    it("refuses a double validation (conditional claim)", async () => {
      prisma.partnerRequest.findFirst.mockResolvedValue(
        awaitingClub() as never,
      );
      prisma.partnerRequest.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.validate("org", "req-1", true)).rejects.toThrow(
        ConflictException,
      );
      expect(partnerships.createPartnershipForClub).not.toHaveBeenCalled();
      expect(notifications.sendToUser).not.toHaveBeenCalled();
    });

    it("gives the request back to the club when the couple cannot be created", async () => {
      prisma.partnerRequest.findFirst.mockResolvedValue(
        awaitingClub() as never,
      );
      partnerships.createPartnershipForClub.mockRejectedValue(
        new BadRequestException("Un couple actif existe déjà"),
      );

      await expect(service.validate("org", "req-1", true)).rejects.toThrow(
        "Un couple actif existe déjà",
      );
      expect(prisma.partnerRequest.updateMany).toHaveBeenLastCalledWith({
        where: {
          id: "req-1",
          status: PartnerRequestStatus.ACCEPTED,
          partnershipId: null,
        },
        data: {
          status: PartnerRequestStatus.PENDING_CLUB,
          clubRespondedAt: null,
        },
      });
      expect(notifications.sendToUser).not.toHaveBeenCalled();
    });
  });
});

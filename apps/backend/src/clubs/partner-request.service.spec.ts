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
  Prisma,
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
    createPartnershipInTransaction: jest.fn(),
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

    describe(`cooldown of ${PARTNER_REQUEST_COOLDOWN_DAYS} days after a decline or a club rejection`, () => {
      beforeEach(() => {
        prisma.user.findFirst.mockResolvedValue({
          id: "bob",
          clubId: "club-2",
        } as never);
      });

      it.each([
        PartnerRequestStatus.DECLINED_BY_PARTNER,
        PartnerRequestStatus.REJECTED_BY_CLUB,
      ])(
        "re-asking after %s: same answer, partner neither linked nor notified",
        async () => {
          // A recent declined/rejected request to the same account exists.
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

      it("looks for a decline or club rejection of this pair within the cooldown, never a cancel", async () => {
        const before = Date.now();
        await service.create("alice", "FFD-2");

        const where = prisma.partnerRequest.count.mock.calls[0][0]?.where;
        expect(where).toEqual({
          requesterId: "alice",
          partnerId: "bob",
          status: {
            in: [
              PartnerRequestStatus.DECLINED_BY_PARTNER,
              PartnerRequestStatus.REJECTED_BY_CLUB,
            ],
          },
          updatedAt: { gte: expect.any(Date) },
        });
        const since = (where?.updatedAt as { gte: Date }).gte.getTime();
        const cooldownMs = PARTNER_REQUEST_COOLDOWN_DAYS * 24 * 60 * 60 * 1000;
        expect(since).toBeGreaterThanOrEqual(before - cooldownMs);
        expect(since).toBeLessThanOrEqual(Date.now() - cooldownMs);
      });

      it("cancel then re-ask a day later: the partner is notified again", async () => {
        // A cancelled request does not match the cooldown lookup.
        prisma.partnerRequest.count.mockResolvedValue(0);

        await service.create("alice", "FFD-2");

        expect(prisma.partnerRequest.create.mock.calls[0][0].data).toEqual(
          expect.objectContaining({ partnerId: "bob" }),
        );
        expect(notifications.sendToUser).toHaveBeenCalledTimes(1);
      });

      it("cancel then re-ask within the day: linked, but not notified twice (#1137)", async () => {
        const before = Date.now();
        prisma.partnerRequest.count
          .mockResolvedValueOnce(0) // no decline nor rejection
          .mockResolvedValueOnce(1); // the request cancelled earlier today

        await expect(service.create("alice", "FFD-2")).resolves.toEqual(
          created(),
        );

        expect(prisma.partnerRequest.create.mock.calls[0][0].data).toEqual(
          expect.objectContaining({ partnerId: "bob" }),
        );
        expect(notifications.sendToUser).not.toHaveBeenCalled();
        const where = prisma.partnerRequest.count.mock.calls[1][0]?.where;
        expect(where).toEqual({
          requesterId: "alice",
          partnerId: "bob",
          createdAt: { gte: expect.any(Date) },
        });
        const since = (where?.createdAt as { gte: Date }).gte.getTime();
        expect(since).toBeGreaterThanOrEqual(before - 24 * 60 * 60 * 1000);
      });

      it("after the cooldown: the partner is notified again", async () => {
        // The old decline is older than the window: the count finds nothing.
        prisma.partnerRequest.count.mockResolvedValue(0);

        await service.create("alice", "FFD-2");

        expect(notifications.sendToUser).toHaveBeenCalledTimes(1);
      });
    });

    it("runs the same queries for a known and an unknown number", async () => {
      const calls = () =>
        [
          prisma.user.findUnique,
          prisma.user.findFirst,
          prisma.partnerRequest.findMany,
          prisma.partnerRequest.count,
          prisma.partnerRequest.create,
        ].map((fn) => fn.mock.calls.length);

      prisma.user.findFirst.mockResolvedValueOnce({
        id: "bob",
        clubId: "club-2",
      } as never);
      await service.create("alice", "FFD-2");
      const known = calls();
      jest.clearAllMocks();
      prisma.user.findFirst.mockResolvedValueOnce(null);
      await service.create("alice", "FFD-404");

      expect(calls()).toEqual(known);
      expect(known).toEqual([1, 1, 1, 2, 1]);
      // Neutral id for the unknown number: never matches a real account.
      expect(prisma.partnerRequest.count.mock.calls[0][0]?.where).toEqual(
        expect.objectContaining({ partnerId: "no-partner" }),
      );
    });

    describe("minors", () => {
      const birth = (age: number | null) =>
        age === null
          ? null
          : new Date(Date.UTC(new Date().getUTCFullYear() - age - 1, 0, 1));
      const withAges = (requester: number | null, partner: number | null) => {
        prisma.user.findUnique.mockResolvedValue({
          firstName: "Alice",
          lastName: "Martin",
          clubId: "club-1",
          birthDate: birth(requester),
        } as never);
        prisma.user.findFirst.mockResolvedValue({
          id: "bob",
          clubId: "club-2",
          birthDate: birth(partner),
        } as never);
      };

      it.each([
        ["an adult", 30],
        ["a requester of unknown age (treated as adult)", null],
      ])(
        "%s asks a minor: same answer and queries as an unknown number, nobody linked nor notified",
        async (_label, requesterAge) => {
          const run = async () => {
            const answer = await service.create("alice", "FFD-2");
            const calls = [
              prisma.user.findUnique,
              prisma.user.findFirst,
              prisma.partnerRequest.findMany,
              prisma.partnerRequest.count,
              prisma.partnerRequest.create,
            ].map((fn) => fn.mock.calls);
            return { answer, calls };
          };
          withAges(requesterAge, 15);
          const minor = await run();
          expect(notifications.sendToUser).not.toHaveBeenCalled();
          expect(prisma.partnerRequest.create.mock.calls[0][0].data).toEqual(
            expect.objectContaining({ partnerId: null }),
          );

          jest.clearAllMocks();
          prisma.user.findFirst.mockResolvedValue(null);
          const unknown = await run();

          expect(minor.answer).toEqual(created());
          expect(unknown.answer).toEqual(minor.answer);
          // Same queries with the same arguments, the cooldown window aside.
          const withoutDates = (calls: unknown) =>
            JSON.stringify(calls).replace(/"gte":"[^"]+"/g, "");
          expect(withoutDates(unknown.calls)).toEqual(
            withoutDates(minor.calls),
          );
        },
      );

      it("counts requests to minors in the open-request cap, like any other", async () => {
        withAges(30, 15);
        prisma.partnerRequest.findMany.mockResolvedValue(
          Array.from({ length: MAX_OPEN_PARTNER_REQUESTS }, (_, i) =>
            created({ id: `r${i}`, partnerLicenseNumber: `N-${i}` }),
          ) as never,
        );

        await expect(service.create("alice", "FFD-2")).rejects.toThrow(
          `Vous avez déjà ${MAX_OPEN_PARTNER_REQUESTS} demandes de couple en cours`,
        );
        expect(prisma.partnerRequest.create).not.toHaveBeenCalled();
      });

      it.each([
        ["minor to minor", 16, 15],
        ["adult to adult", 30, 25],
        ["adult to a partner of unknown age", 30, null],
        ["minor to adult", 16, 30],
      ])("%s is allowed", async (_label, requesterAge, partnerAge) => {
        withAges(requesterAge, partnerAge);

        await expect(service.create("alice", "FFD-2")).resolves.toEqual(
          created(),
        );
        expect(notifications.sendToUser).toHaveBeenCalledTimes(1);
      });
    });

    it("a parallel request with the same number answers with the winner's row", async () => {
      prisma.user.findFirst.mockResolvedValue(null);
      prisma.partnerRequest.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError("unique", {
          code: "P2002",
          clientVersion: "test",
        }),
      );
      prisma.partnerRequest.findFirst.mockResolvedValue(
        created({ id: "req-winner" }) as never,
      );

      await expect(service.create("alice", "FFD-2")).resolves.toEqual(
        created({ id: "req-winner" }),
      );
      expect(prisma.partnerRequest.findFirst.mock.calls[0][0]?.where).toEqual({
        requesterId: "alice",
        partnerLicenseNumber: "FFD-2",
        status: {
          in: [
            PartnerRequestStatus.PENDING_PARTNER,
            PartnerRequestStatus.PENDING_CLUB,
          ],
        },
      });
      expect(notifications.sendToUser).not.toHaveBeenCalled();
    });

    it("any other write error is not swallowed", async () => {
      prisma.user.findFirst.mockResolvedValue(null);
      prisma.partnerRequest.create.mockRejectedValue(new Error("db down"));
      await expect(service.create("alice", "FFD-2")).rejects.toThrow("db down");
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
      createdAt: NOW,
      requester: { firstName: "Alice", lastName: "Martin", clubId: "club-1" },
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
        where: {
          id: "req-1",
          status: PartnerRequestStatus.PENDING_PARTNER,
          // The requester must still be in that club when it is written.
          requester: { clubId: "club-1" },
        },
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

    describe("the requester came of age, the partner is still a minor", () => {
      const birth = (age: number) =>
        new Date(Date.UTC(new Date().getUTCFullYear() - age, 0, 1));
      const withAges = (requester: number, partner: number) => {
        prisma.partnerRequest.findFirst.mockResolvedValue({
          ...pending,
          // Ages are as of today, so the request is too: sent last year, the
          // one from 19 to 18 went from an adult to a minor.
          createdAt: new Date(),
          requester: { ...pending.requester, birthDate: birth(requester) },
          partner: { ...pending.partner, birthDate: birth(partner) },
        } as never);
        prisma.partnerRequest.updateMany.mockResolvedValue({ count: 1 });
      };

      it.each([
        ["accepting", true],
        ["declining", false],
      ])("%s closes it as CANCELLED, nobody notified", async (_l, accepted) => {
        withAges(18, 15);

        const result = await service.respond("bob", "req-1", accepted);

        expect(result.status).toBe(PartnerRequestStatus.CANCELLED);
        expect(prisma.partnerRequest.updateMany).toHaveBeenCalledTimes(1);
        expect(prisma.partnerRequest.updateMany).toHaveBeenCalledWith({
          where: { id: "req-1", status: PartnerRequestStatus.PENDING_PARTNER },
          data: { status: PartnerRequestStatus.CANCELLED },
        });
        expect(notifications.sendToUser).not.toHaveBeenCalled();
        expect(partnerships.notifyClubOrganizersForClub).not.toHaveBeenCalled();
      });

      it.each([
        ["both still minors", 17, 15],
        ["both adults now", 19, 18],
      ])("%s: accepting works as usual", async (_l, requester, partner) => {
        withAges(requester, partner);

        const result = await service.respond("bob", "req-1", true);

        expect(result.status).toBe(PartnerRequestStatus.PENDING_CLUB);
      });
    });

    it("requester left the club: closed as CANCELLED, nobody notified", async () => {
      prisma.partnerRequest.findFirst.mockResolvedValue({
        ...pending,
        requester: { ...pending.requester, clubId: "club-9" },
      } as never);
      prisma.partnerRequest.updateMany.mockResolvedValue({ count: 1 });

      const result = await service.respond("bob", "req-1", true);

      expect(result).toEqual({
        id: "req-1",
        status: PartnerRequestStatus.CANCELLED,
      });
      expect(prisma.partnerRequest.updateMany).toHaveBeenCalledWith({
        where: { id: "req-1", status: PartnerRequestStatus.PENDING_PARTNER },
        data: { status: PartnerRequestStatus.CANCELLED },
      });
      expect(notifications.sendToUser).not.toHaveBeenCalled();
      expect(partnerships.notifyClubOrganizersForClub).not.toHaveBeenCalled();
    });

    it("the answer stands when a notification fails (logged by request id only)", async () => {
      prisma.partnerRequest.findFirst.mockResolvedValue(pending as never);
      prisma.partnerRequest.updateMany.mockResolvedValue({ count: 1 });
      partnerships.notifyClubOrganizersForClub.mockRejectedValueOnce(
        new Error("push down"),
      );
      const warn = jest
        .spyOn(Logger.prototype, "warn")
        .mockImplementation(() => undefined);

      await expect(service.respond("bob", "req-1", true)).resolves.toEqual({
        id: "req-1",
        status: PartnerRequestStatus.PENDING_CLUB,
      });
      expect(String(warn.mock.calls[0][0])).toBe(
        "Couple request req-1: notification failed",
      );
      warn.mockRestore();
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
    const notifySecondClub = jest.fn();
    const couple = (status: PartnershipStatus) => ({
      partnership: { id: "p-1", status },
      notifySecondClub,
    });

    beforeEach(() => {
      prisma.partnerRequest.updateMany.mockResolvedValue({ count: 1 });
      // Interactive transaction: the callback runs on the same mock.
      prisma.$transaction.mockImplementation(
        (fn: (tx: typeof prisma) => Promise<unknown>) => fn(prisma),
      );
      notifySecondClub.mockResolvedValue(undefined);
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

    it("claims and creates the couple in one transaction, linked to the request", async () => {
      prisma.partnerRequest.findFirst.mockResolvedValue(
        awaitingClub() as never,
      );
      partnerships.createPartnershipInTransaction.mockResolvedValue(
        couple(PartnershipStatus.ACTIVE),
      );

      const result = await service.validate("org", "req-1", true);

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.partnerRequest.updateMany).toHaveBeenCalledWith({
        where: {
          id: "req-1",
          status: PartnerRequestStatus.PENDING_CLUB,
          requester: { clubId: "club-1" },
        },
        data: {
          status: PartnerRequestStatus.ACCEPTED,
          clubRespondedAt: expect.any(Date),
        },
      });
      // Same transaction client, and the link is written with the couple.
      expect(partnerships.createPartnershipInTransaction).toHaveBeenCalledWith(
        prisma,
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
      // Notified after the commit: the second club, then both dancers.
      expect(notifySecondClub).toHaveBeenCalledTimes(1);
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
      partnerships.createPartnershipInTransaction.mockResolvedValue(
        couple(PartnershipStatus.PENDING_SECOND_CLUB),
      );

      const result = await service.validate("org", "req-1", true);

      expect(partnerships.createPartnershipInTransaction).toHaveBeenCalledWith(
        prisma,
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
      expect(
        partnerships.createPartnershipInTransaction,
      ).not.toHaveBeenCalled();
      expect(notifications.sendToUser).toHaveBeenCalledTimes(2);
      expect(notifications.sendToUser.mock.calls[0][4]).toEqual(
        expect.objectContaining({ type: "partner_request_rejected_by_club" }),
      );
      // The crossed request this club also had to decide on goes with it.
      expect(prisma.partnerRequest.updateMany).toHaveBeenLastCalledWith({
        where: {
          OR: [
            { requesterId: "alice", partnerId: "bob" },
            { requesterId: "bob", partnerId: "alice" },
          ],
          clubId: "club-1",
          status: PartnerRequestStatus.PENDING_CLUB,
        },
        data: {
          status: PartnerRequestStatus.REJECTED_BY_CLUB,
          clubRespondedAt: expect.any(Date),
        },
      });
    });

    it("refuses a double validation (conditional claim)", async () => {
      prisma.partnerRequest.findFirst.mockResolvedValue(
        awaitingClub() as never,
      );
      prisma.partnerRequest.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.validate("org", "req-1", true)).rejects.toThrow(
        ConflictException,
      );
      expect(
        partnerships.createPartnershipInTransaction,
      ).not.toHaveBeenCalled();
      expect(notifications.sendToUser).not.toHaveBeenCalled();
    });

    it("a couple refused by the club checks fails the whole transaction (no compensation write)", async () => {
      prisma.partnerRequest.findFirst.mockResolvedValue(
        awaitingClub() as never,
      );
      partnerships.createPartnershipInTransaction.mockRejectedValue(
        new BadRequestException("Un couple actif existe déjà"),
      );

      await expect(service.validate("org", "req-1", true)).rejects.toThrow(
        "Un couple actif existe déjà",
      );
      // The claim is rolled back with the transaction: one write only.
      expect(prisma.partnerRequest.updateMany).toHaveBeenCalledTimes(1);
      expect(notifications.sendToUser).not.toHaveBeenCalled();
    });

    it("the decision stands when a notification fails", async () => {
      prisma.partnerRequest.findFirst.mockResolvedValue(
        awaitingClub() as never,
      );
      partnerships.createPartnershipInTransaction.mockResolvedValue(
        couple(PartnershipStatus.ACTIVE),
      );
      notifications.sendToUser.mockRejectedValue(new Error("push down"));
      const warn = jest
        .spyOn(Logger.prototype, "warn")
        .mockImplementation(() => undefined);

      await expect(service.validate("org", "req-1", true)).resolves.toEqual(
        expect.objectContaining({ partnershipId: "p-1" }),
      );
      expect(String(warn.mock.calls[0][0])).toBe(
        "Couple request req-1: notification failed",
      );
      warn.mockRestore();
    });
  });
});

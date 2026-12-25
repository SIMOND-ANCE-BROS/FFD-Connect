import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { DeepMockProxy, mockDeep } from "jest-mock-extended";
import type { ClubAnnouncementsService } from "../announcements/club-announcements.service";
import { ClubsService } from "../clubs/clubs.service";
import { PrismaService } from "../prisma/prisma.service";
import { ClubMembershipsQueryService } from "./club-memberships.query-service";
import { ClubMembershipsService } from "./club-memberships.service";
import { currentSeason } from "./membership-season";

/**
 * Season memberships (#647), rules only: what a real database guarantees is in
 * test/club-memberships.integration-spec.ts.
 */
describe("ClubMembershipsService and its query service (#647)", () => {
  const season = currentSeason();
  const plan = (id: string, priceCents = 25000) => ({
    id,
    label: `Formule ${id}`,
    description: null,
    priceCents,
  });
  const campaign = (over = {}) =>
    ({
      id: "camp",
      season,
      isOpen: true,
      plans: [plan("p1")],
      ...over,
    }) as never;
  const cash = { planId: "p1", paymentMethod: "CASH" as const };
  const paid = { ...cash, status: "PAID" as const };

  let prisma: DeepMockProxy<PrismaClient>;
  let query: ClubMembershipsQueryService;
  let service: ClubMembershipsService;
  let sendAnnouncement: jest.Mock;

  beforeEach(() => {
    prisma = mockDeep<PrismaClient>();
    prisma.$transaction.mockImplementation(((run: (tx: unknown) => unknown) =>
      run(prisma)) as never);
    const clubs = {
      getClubIdForOrganizer: jest.fn().mockResolvedValue("c1"),
    } as unknown as ClubsService;
    const db = prisma as unknown as PrismaService;
    query = new ClubMembershipsQueryService(db, clubs);
    sendAnnouncement = jest.fn().mockResolvedValue({ recipientCount: 2 });
    service = new ClubMembershipsService(db, clubs, query, {
      send: sendAnnouncement,
    } as unknown as ClubAnnouncementsService);
    const account = { clubId: "c1", clubName: "Club" } as never;
    prisma.user.findUnique.mockResolvedValue(account);
    prisma.user.findUniqueOrThrow.mockResolvedValue(account);
    prisma.user.count.mockResolvedValue(1);
    prisma.clubMembershipCampaign.findUnique.mockResolvedValue(campaign());
  });

  describe("remindNotRenewed", () => {
    beforeEach(() => {
      prisma.announcement.count.mockResolvedValue(0);
    });

    it("writes to the members without a membership only", async () => {
      await expect(
        service.remindNotRenewed("u1", season, "r1"),
      ).resolves.toEqual({ recipientCount: 2 });
      expect(sendAnnouncement).toHaveBeenCalledWith(
        "u1",
        expect.objectContaining({
          id: "r1",
          title: `Votre adhésion ${season}-${season + 1}`,
        }),
        expect.objectContaining({
          where: {
            clubMemberships: { none: { campaign: { clubId: "c1", season } } },
          },
        }),
      );
    });

    it("refuses a second reminder within a week", async () => {
      prisma.announcement.count.mockResolvedValue(1);
      await expect(
        service.remindNotRenewed("u1", season, "r2"),
      ).rejects.toThrow(ConflictException);
      expect(sendAnnouncement).not.toHaveBeenCalled();
    });

    it("refuses while the campaign is closed or the season is over", async () => {
      await expect(
        service.remindNotRenewed("u1", season - 1, "r3"),
      ).rejects.toThrow(BadRequestException);
      prisma.clubMembershipCampaign.findUnique.mockResolvedValue(
        campaign({ isOpen: false }),
      );
      await expect(
        service.remindNotRenewed("u1", season, "r3"),
      ).rejects.toThrow(BadRequestException);
      expect(sendAnnouncement).not.toHaveBeenCalled();
    });
  });

  describe("saveCampaign", () => {
    const input = (id?: string) => ({
      isOpen: true,
      plans: [{ id, label: "Adulte", priceCents: 100 }],
    });

    beforeEach(() => {
      prisma.clubMembershipCampaign.upsert.mockResolvedValue(campaign());
      prisma.clubMembershipCampaign.findUniqueOrThrow.mockResolvedValue(
        campaign(),
      );
      prisma.clubMembershipPlan.findMany.mockResolvedValue([
        { id: "p1" },
      ] as never);
    });

    it("updates a known plan, creates a new one, archives the others", async () => {
      await service.saveCampaign("u1", season, {
        isOpen: true,
        plans: [
          { id: "p1", label: "Adulte", description: "", priceCents: 100 },
          { label: "Jeune", priceCents: 50 },
        ],
      });
      expect(prisma.clubMembershipPlan.updateMany).toHaveBeenCalledWith({
        where: { campaignId: "camp", archivedAt: null, id: { notIn: ["p1"] } },
        data: { archivedAt: expect.any(Date) },
      });
      expect(prisma.clubMembershipPlan.update.mock.calls[0][0]).toMatchObject({
        where: { id: "p1" },
        data: { description: null, position: 0 },
      });
      expect(prisma.clubMembershipPlan.create.mock.calls[0][0].data).toEqual({
        campaignId: "camp",
        label: "Jeune",
        description: null,
        priceCents: 50,
        position: 1,
      });
    });

    it.each([
      ["another season", season + 2, input()],
      ["an open campaign without plans", season, { isOpen: true, plans: [] }],
      [
        "a plan listed twice",
        season,
        { isOpen: true, plans: [...input("p1").plans, ...input("p1").plans] },
      ],
      ["a plan of another campaign", season, input("other")],
    ])("refuses %s", async (_, year, body) => {
      await expect(service.saveCampaign("u1", year, body)).rejects.toThrow(
        BadRequestException,
      );
      expect(prisma.clubMembershipPlan.updateMany).not.toHaveBeenCalled();
    });
  });

  describe("chooseMine", () => {
    it("freezes the plan's label and price", async () => {
      prisma.clubMembership.createMany.mockResolvedValue({ count: 1 });
      await service.chooseMine("m1", season, cash);
      expect(prisma.clubMembership.createMany).toHaveBeenCalledWith({
        data: {
          campaignId: "camp",
          userId: "m1",
          planId: "p1",
          planLabel: "Formule p1",
          amountCents: 25000,
          paymentMethod: "CASH",
        },
        skipDuplicates: true,
      });
      expect(prisma.clubMembership.updateMany).not.toHaveBeenCalled();
    });

    it("changes an unpaid choice, never a paid one", async () => {
      prisma.clubMembership.createMany.mockResolvedValue({ count: 0 });
      prisma.clubMembership.updateMany.mockResolvedValueOnce({ count: 1 });
      await service.chooseMine("m1", season, cash);
      expect(
        prisma.clubMembership.updateMany.mock.calls[0][0].where,
      ).toMatchObject({ status: "PENDING_PAYMENT" });

      prisma.clubMembership.updateMany.mockResolvedValueOnce({ count: 0 });
      await expect(service.chooseMine("m1", season, cash)).rejects.toThrow(
        ConflictException,
      );
    });

    it("refuses a closed campaign, a past season, no club, an unknown plan", async () => {
      await expect(service.chooseMine("m1", season - 1, cash)).rejects.toThrow(
        NotFoundException,
      );
      await expect(
        service.chooseMine("m1", season, { ...cash, planId: "x" }),
      ).rejects.toThrow(BadRequestException);
      prisma.clubMembershipCampaign.findUnique.mockResolvedValue(
        campaign({ isOpen: false }),
      );
      await expect(service.chooseMine("m1", season, cash)).rejects.toThrow(
        NotFoundException,
      );
      prisma.user.findUnique.mockResolvedValue(null);
      await expect(service.chooseMine("m1", season, cash)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe("recordForMember", () => {
    it("creates a paid membership", async () => {
      prisma.clubMembership.findUnique.mockResolvedValue(null);
      await service.recordForMember("u1", season, "m1", paid);
      expect(
        prisma.clubMembership.upsert.mock.calls[0][0].create,
      ).toMatchObject({
        userId: "m1",
        amountCents: 25000,
        status: "PAID",
        paidAt: expect.any(Date),
      });
    });

    it("keeps the agreed price and the payment date of the same plan", async () => {
      const paidAt = new Date("2026-09-10T10:00:00Z");
      prisma.clubMembership.findUnique.mockResolvedValue({
        planId: "p1",
        paidAt,
      } as never);
      await service.recordForMember("u1", season, "m1", paid);
      expect(prisma.clubMembership.update.mock.calls[0][0].data).toEqual({
        paymentMethod: "CASH",
        status: "PAID",
        paidAt,
      });
    });

    it("back to pending: no payment date; another plan: its price", async () => {
      prisma.clubMembership.findUnique.mockResolvedValue({
        planId: "old",
        paidAt: new Date(),
      } as never);
      await service.recordForMember("u1", season, "m1", {
        ...cash,
        status: "PENDING_PAYMENT",
      });
      expect(prisma.clubMembership.update.mock.calls[0][0].data).toMatchObject({
        planId: "p1",
        amountCents: 25000,
        paidAt: null,
      });
    });

    it("refuses a stranger and a season without campaign", async () => {
      prisma.clubMembershipCampaign.findUnique.mockResolvedValue(null);
      await expect(
        service.recordForMember("u1", season, "m1", paid),
      ).rejects.toThrow("Aucune campagne");
      prisma.user.count.mockResolvedValue(0);
      await expect(
        service.recordForMember("u1", season, "m1", paid),
      ).rejects.toThrow("Membre introuvable");
    });
  });

  it("removeForMember: unpaid removed, paid refused, none reported", async () => {
    prisma.clubMembership.deleteMany.mockResolvedValueOnce({ count: 1 });
    await expect(
      service.removeForMember("u1", season, "m1"),
    ).resolves.toBeUndefined();
    prisma.clubMembership.deleteMany.mockResolvedValue({ count: 0 });
    prisma.clubMembership.count.mockResolvedValueOnce(1);
    await expect(service.removeForMember("u1", season, "m1")).rejects.toThrow(
      ConflictException,
    );
    prisma.clubMembership.count.mockResolvedValueOnce(0);
    await expect(service.removeForMember("u1", season, "m1")).rejects.toThrow(
      NotFoundException,
    );
  });

  describe("reads", () => {
    it("getCampaign: the saved one, or a closed and empty one", async () => {
      await expect(query.getCampaign("u1", season)).resolves.toEqual({
        season,
        isOpen: true,
        plans: [plan("p1")],
      });
      prisma.clubMembershipCampaign.findUnique.mockResolvedValue(null);
      await expect(query.getCampaign("u1", season)).resolves.toEqual({
        season,
        isOpen: false,
        plans: [],
      });
    });

    it("getFollowUp: counts, page and total of the filtered list", async () => {
      const counts = () =>
        prisma.user.count
          .mockResolvedValueOnce(5)
          .mockResolvedValueOnce(2)
          .mockResolvedValueOnce(1);
      prisma.user.findMany.mockResolvedValue([
        { id: "m1", firstName: "A", lastName: "B", clubMemberships: [] },
      ] as never);
      counts();
      await expect(
        query.getFollowUp("u1", season, { followUp: "NOT_RENEWED", take: 1 }),
      ).resolves.toEqual({
        counts: { members: 5, paid: 2, pendingPayment: 1, notRenewed: 2 },
        data: [{ id: "m1", firstName: "A", lastName: "B", membership: null }],
        meta: { total: 2, skip: 0, take: 1, hasMore: true },
      });
      counts();
      await expect(query.getFollowUp("u1", season, {})).resolves.toMatchObject({
        meta: { total: 5, take: 10, hasMore: false },
      });
    });

    it("getFollowUp: an account without a resolvable club lists nobody", async () => {
      prisma.user.findUniqueOrThrow.mockResolvedValue({
        clubId: null,
        clubName: null,
      } as never);
      prisma.user.count.mockResolvedValue(0);
      prisma.user.findMany.mockResolvedValue([]);
      await query.getFollowUp("u1", season, {});
      expect(prisma.user.findMany.mock.calls[0][0]?.where).toEqual({
        id: { in: [] },
      });
    });

    it("getMine: own club's campaigns with my membership, or nothing", async () => {
      prisma.clubMembershipCampaign.findMany.mockResolvedValue([
        { season, isOpen: true, plans: [], memberships: [{ id: "a" }] },
        { season: season + 1, isOpen: true, plans: [], memberships: [] },
      ] as never);
      await expect(query.getMine("m1")).resolves.toMatchObject([
        { season, membership: { id: "a" } },
        { season: season + 1, membership: null },
      ]);
      prisma.user.findUnique.mockResolvedValue(null);
      await expect(query.getMine("m1")).resolves.toEqual([]);
    });
  });
});

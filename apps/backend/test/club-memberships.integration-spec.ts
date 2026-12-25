/**
 * Season memberships of a club (#647) on a real database: campaign and plans,
 * the member's choice, the club's record of payments, and who sees whom.
 * Fictitious names only.
 */
import { randomUUID } from "crypto";
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import { TestingModule } from "@nestjs/testing";
import { UserRole } from "@prisma/client";
import { ClubMembershipsQueryService } from "../src/club-memberships/club-memberships.query-service";
import { ClubMembershipsService } from "../src/club-memberships/club-memberships.service";
import { currentSeason } from "../src/club-memberships/membership-season";
import { PrismaService } from "../src/prisma/prisma.service";
import { UsersService } from "../src/users/users.service";
import { buildServiceModule } from "./integration-app.builder";

describe("Club memberships (#647, integration, real DB)", () => {
  const season = currentSeason();
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let service: ClubMembershipsService;
  let query: ClubMembershipsQueryService;
  const clubIds: string[] = [];
  const userIds: string[] = [];

  beforeAll(async () => {
    const built = await buildServiceModule();
    moduleRef = built.module;
    prisma = built.prisma;
    service = moduleRef.get(ClubMembershipsService);
    query = moduleRef.get(ClubMembershipsQueryService);
  });

  afterEach(async () => {
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.club.deleteMany({ where: { id: { in: clubIds } } });
    // Everything goes with the club.
    expect(
      await prisma.clubMembershipCampaign.count({
        where: { clubId: { in: clubIds } },
      }),
    ).toBe(0);
    userIds.length = 0;
    clubIds.length = 0;
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  const user = async (
    role: UserRole,
    club: { clubId?: string; clubName?: string },
    lastName = "Test",
  ) => {
    const { id } = await prisma.user.create({
      data: {
        email: `${randomUUID()}@test.local`,
        password: "x",
        firstName: "Test",
        lastName,
        role,
        ...club,
      },
    });
    userIds.push(id);
    return id;
  };

  /** A club, its account and an open campaign with two plans. */
  const setup = async () => {
    const name = `Club ${randomUUID()}`;
    const { id: clubId } = await prisma.club.create({ data: { name } });
    clubIds.push(clubId);
    const account = await user(UserRole.CLUB, { clubId });
    const { plans } = await service.saveCampaign(account, season, {
      isOpen: true,
      plans: [
        { label: "Adulte", priceCents: 25000, description: "Deux cours" },
        { label: "Jeune", priceCents: 15000 },
      ],
    });
    return { name, clubId, account, adult: plans[0], youth: plans[1] };
  };

  const cash = (planId: string) => ({ planId, paymentMethod: "CASH" as const });
  const paid = (planId: string) => ({
    planId,
    paymentMethod: "CHECK" as const,
    status: "PAID" as const,
  });
  const pending = (planId: string) => ({
    ...paid(planId),
    status: "PENDING_PAYMENT" as const,
  });

  it("keeps the plans in the club's order and archives those left out", async () => {
    const { account, adult, youth } = await setup();
    const saved = await service.saveCampaign(account, season, {
      isOpen: true,
      plans: [
        { label: "Loisir", priceCents: 0 },
        { id: youth.id, label: "Jeune -18", priceCents: 16000 },
      ],
    });
    expect(saved.plans).toMatchObject([
      { label: "Loisir", description: null, priceCents: 0 },
      { id: youth.id, label: "Jeune -18", priceCents: 16000 },
    ]);
    await expect(query.getCampaign(account, season)).resolves.toEqual(saved);
    // An archived plan can neither come back nor be chosen.
    await expect(
      service.saveCampaign(account, season, {
        isOpen: true,
        plans: [{ id: adult.id, label: "Adulte", priceCents: 1 }],
      }),
    ).rejects.toThrow("Un tarif n'existe plus");
    await expect(query.getCampaign(account, season)).resolves.toEqual(saved);
  });

  it("reminds only the club's own members without a membership, once a week", async () => {
    const { clubId, account, adult } = await setup();
    const other = await setup();
    const renewed = await user(UserRole.LICENSEE, { clubId });
    const late = await user(UserRole.LICENSEE, { clubId });
    await user(UserRole.LICENSEE, { clubId: other.clubId });
    await service.chooseMine(renewed, season, cash(adult.id));
    const id = randomUUID();
    try {
      const sent = await service.remindNotRenewed(account, season, id);
      expect(sent.recipientCount).toBe(1);
      const received = await prisma.notification.findMany({
        where: { userId: { in: userIds } },
        select: { userId: true },
      });
      expect(received).toEqual([{ userId: late }]);
      await expect(
        service.remindNotRenewed(account, season, randomUUID()),
      ).rejects.toThrow(ConflictException);
    } finally {
      await prisma.announcement.deleteMany({ where: { id } });
    }
  });

  it("refuses an incoherent campaign", async () => {
    const { account, adult } = await setup();
    const other = await setup();
    const save = (s: number, isOpen: boolean, plans: { id?: string }[]) =>
      service.saveCampaign(account, s, {
        isOpen,
        plans: plans.map((plan) => ({ ...plan, label: "A", priceCents: 1 })),
      });
    await expect(save(season, true, [])).rejects.toThrow(BadRequestException);
    await expect(save(season - 1, false, [])).rejects.toThrow(
      BadRequestException,
    );
    await expect(
      save(season, true, [{ id: adult.id }, { id: adult.id }]),
    ).rejects.toThrow("deux fois");
    // Another club's plan is unknown here, and stays untouched.
    await expect(save(season, true, [{ id: other.adult.id }])).rejects.toThrow(
      "Un tarif n'existe plus",
    );
    await expect(
      query.getCampaign(other.account, season),
    ).resolves.toMatchObject({ plans: [{ label: "Adulte" }, {}] });
    // Never saved: closed and empty.
    await expect(query.getCampaign(account, season + 1)).resolves.toEqual({
      season: season + 1,
      isOpen: false,
      plans: [],
    });
  });

  it("lets a member choose, change their mind, then not once paid", async () => {
    const { clubId, account, adult, youth } = await setup();
    const member = await user(UserRole.LICENSEE, { clubId });
    await expect(query.getMine(member)).resolves.toMatchObject([
      { season, isOpen: true, membership: null },
    ]);

    await expect(
      service.chooseMine(member, season, cash(adult.id)),
    ).resolves.toMatchObject({
      planLabel: "Adulte",
      amountCents: 25000,
      status: "PENDING_PAYMENT",
      paidAt: null,
    });
    await service.chooseMine(member, season, cash(youth.id));

    // The price agreed is kept when the club changes or removes the plan.
    await service.saveCampaign(account, season, {
      isOpen: false,
      plans: [{ id: adult.id, label: "Adulte", priceCents: 30000 }],
    });
    const recorded = await service.recordForMember(
      account,
      season,
      member,
      paid(youth.id),
    );
    expect(recorded).toMatchObject({
      planLabel: "Jeune",
      amountCents: 15000,
      status: "PAID",
      paymentMethod: "CHECK",
      paidAt: expect.any(Date),
    });
    // Recorded twice: the payment date does not move.
    await expect(
      service.recordForMember(account, season, member, paid(youth.id)),
    ).resolves.toMatchObject({ paidAt: recorded.paidAt });

    // Closed campaign: still visible to who joined, no longer to choose from.
    await expect(query.getMine(member)).resolves.toMatchObject([
      { isOpen: false, membership: { status: "PAID" } },
    ]);
    await expect(
      service.chooseMine(member, season, cash(adult.id)),
    ).rejects.toThrow(NotFoundException);
    await service.saveCampaign(account, season, {
      isOpen: true,
      plans: [{ id: adult.id, label: "Adulte", priceCents: 30000 }],
    });
    await expect(
      service.chooseMine(member, season, cash(adult.id)),
    ).rejects.toThrow(ConflictException);
    await expect(
      service.chooseMine(member, season, cash(youth.id)),
    ).rejects.toThrow("plus proposé");
  });

  it("two parallel choices make one membership", async () => {
    const { clubId, adult, youth } = await setup();
    const member = await user(UserRole.LICENSEE, { clubId });
    await Promise.all([
      service.chooseMine(member, season, cash(adult.id)),
      service.chooseMine(member, season, cash(youth.id)),
    ]);
    expect(
      await prisma.clubMembership.count({ where: { userId: member } }),
    ).toBe(1);
  });

  it("a member only sees and joins their own club's campaign", async () => {
    const mine = await setup();
    const other = await setup();
    const member = await user(UserRole.LICENSEE, { clubId: mine.clubId });
    const alone = await user(UserRole.LICENSEE, {});
    await expect(
      service.chooseMine(member, season, cash(other.adult.id)),
    ).rejects.toThrow(BadRequestException);
    await expect(query.getMine(alone)).resolves.toEqual([]);
    await expect(query.getMine(randomUUID())).resolves.toEqual([]);
    await expect(
      service.chooseMine(alone, season, cash(mine.adult.id)),
    ).rejects.toThrow(NotFoundException);
    // Past season: over, even if the club left it open.
    await prisma.clubMembershipCampaign.update({
      where: { clubId_season: { clubId: mine.clubId, season } },
      data: { season: season - 1 },
    });
    await expect(query.getMine(member)).resolves.toEqual([]);
    await expect(
      service.chooseMine(member, season - 1, cash(mine.adult.id)),
    ).rejects.toThrow(NotFoundException);
  });

  it("follows up the current members only, with their name and membership", async () => {
    const { name, clubId, account, adult, youth } = await setup();
    const other = await setup();
    const a = await user(UserRole.LICENSEE, { clubId }, "Aaa");
    const b = await user(UserRole.LICENSEE, { clubId }, "Bbb");
    // Legacy member: linked by the club's name only.
    const c = await user(UserRole.LICENSEE, { clubName: name }, "Ccc");
    const gone = await user(UserRole.LICENSEE, { clubId }, "Ddd");
    await user(UserRole.LICENSEE, { clubId: other.clubId }, "Eee");
    await service.recordForMember(account, season, a, paid(adult.id));
    await service.chooseMine(b, season, cash(youth.id));
    await service.recordForMember(account, season, gone, paid(adult.id));
    await prisma.user.update({
      where: { id: gone },
      data: { clubId: other.clubId },
    });

    const all = await query.getFollowUp(account, season, {});
    // A linked account lists linked members (#749); a legacy account, both.
    expect(all.counts).toEqual({
      members: 2,
      paid: 1,
      pendingPayment: 1,
      notRenewed: 0,
    });
    expect(all.data.map((row) => row.id)).toEqual([a, b]);
    expect(Object.keys(all.data[0]).sort()).toEqual([
      "firstName",
      "id",
      "lastName",
      "membership",
    ]);

    const legacy = await user(UserRole.CLUB, { clubName: name });
    const page = await query.getFollowUp(legacy, season, {
      followUp: "NOT_RENEWED",
      take: 1,
    });
    expect(page).toMatchObject({
      counts: { members: 3, paid: 1, pendingPayment: 1, notRenewed: 1 },
      data: [{ id: c, membership: null }],
      meta: { total: 1, hasMore: false },
    });
    await expect(
      query.getFollowUp(account, season, { followUp: "PAID" }),
    ).resolves.toMatchObject({ data: [{ id: a }], meta: { total: 1 } });
    await expect(
      query.getFollowUp(account, season, { take: 1 }),
    ).resolves.toMatchObject({ meta: { total: 2, hasMore: true } });
  });

  it("the club corrects and removes an entry, never another club's member", async () => {
    const { clubId, account, adult, youth } = await setup();
    const other = await setup();
    const member = await user(UserRole.LICENSEE, { clubId });
    const stranger = await user(UserRole.LICENSEE, { clubId: other.clubId });
    await service.recordForMember(account, season, member, paid(adult.id));
    await expect(
      service.removeForMember(account, season, member),
    ).rejects.toThrow(ConflictException);
    await expect(
      service.recordForMember(account, season, member, pending(youth.id)),
    ).resolves.toMatchObject({
      planLabel: "Jeune",
      amountCents: 15000,
      paidAt: null,
    });
    await service.removeForMember(account, season, member);
    await expect(
      service.removeForMember(account, season, member),
    ).rejects.toThrow("pas d'adhésion");

    for (const target of [stranger, randomUUID(), account]) {
      await expect(
        service.recordForMember(account, season, target, paid(adult.id)),
      ).rejects.toThrow("Membre introuvable");
      await expect(
        service.removeForMember(account, season, target),
      ).rejects.toThrow("Membre introuvable");
    }
    await expect(
      service.recordForMember(account, season + 1, member, paid(adult.id)),
    ).rejects.toThrow("Aucune campagne");
    // A licensee has no club to manage.
    await expect(
      service.recordForMember(member, season, member, paid(adult.id)),
    ).rejects.toThrow(BadRequestException);
  });

  it("the member's data export includes the membership; deletion erases it", async () => {
    const { name, clubId, account, adult } = await setup();
    const member = await user(UserRole.LICENSEE, { clubId });
    await service.recordForMember(account, season, member, paid(adult.id));
    const { data } = await moduleRef.get(UsersService).exportMyData(member);
    expect(data.clubMemberships).toEqual([
      expect.objectContaining({
        planLabel: "Adulte",
        amountCents: 25000,
        status: "PAID",
        campaign: { season, club: { name } },
      }),
    ]);
    await prisma.user.delete({ where: { id: member } });
    expect(
      await prisma.clubMembership.count({
        where: { campaign: { clubId } },
      }),
    ).toBe(0);
  });
});

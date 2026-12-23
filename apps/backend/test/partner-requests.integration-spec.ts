import { randomUUID } from "crypto";
import { ConflictException } from "@nestjs/common";
import { TestingModule } from "@nestjs/testing";
import {
  PartnerRequestStatus,
  PartnershipStatus,
  UserRole,
} from "@prisma/client";
import { PartnerRequestRetentionService } from "../src/clubs/partner-request-retention.service";
import { PartnerRequestQueryService } from "../src/clubs/partner-request-query.service";
import { PartnerRequestService } from "../src/clubs/partner-request.service";
import { PartnershipService } from "../src/clubs/partnership.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { buildServiceModule } from "./integration-app.builder";

/**
 * Couple requests of licensees (#875) on a real database: the guarantees
 * that mocks cannot show — the partial unique index (one OPEN request per
 * requester and number), the conditional claim of a club validation, and
 * the claim + couple creation rolled back together. Fictitious names only.
 */
describe("Couple requests (integration, real DB)", () => {
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let service: PartnerRequestService;
  let queries: PartnerRequestQueryService;
  let partnerships: PartnershipService;
  const userIds: string[] = [];
  const clubIds: string[] = [];
  const licenseNumbers: string[] = [];

  beforeAll(async () => {
    const built = await buildServiceModule();
    moduleRef = built.module;
    prisma = built.prisma;
    service = moduleRef.get(PartnerRequestService);
    queries = moduleRef.get(PartnerRequestQueryService);
    partnerships = moduleRef.get(PartnershipService);
  });

  afterEach(async () => {
    await prisma.notification.deleteMany({
      where: { userId: { in: userIds } },
    });
    await prisma.partnership.deleteMany({
      where: { clubId: { in: clubIds } },
    });
    // Cascades to the couple requests.
    await prisma.license.deleteMany({
      where: { number: { in: licenseNumbers } },
    });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.club.deleteMany({ where: { id: { in: clubIds } } });
    userIds.length = 0;
    clubIds.length = 0;
    licenseNumbers.length = 0;
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  const club = async () => {
    const c = await prisma.club.create({
      data: { name: `Club ${randomUUID()}` },
    });
    clubIds.push(c.id);
    return c;
  };

  const user = async (
    clubId: string,
    role: UserRole,
    licenseNumber?: string,
    birthDate = new Date("1990-01-01T00:00:00Z"),
  ) => {
    const u = await prisma.user.create({
      data: {
        email: `${randomUUID()}@test.local`,
        password: "x",
        firstName: "Test",
        lastName: "Couple",
        role,
        clubId,
        birthDate,
      },
    });
    userIds.push(u.id);
    if (licenseNumber) {
      licenseNumbers.push(licenseNumber);
      await prisma.license.create({
        data: {
          number: licenseNumber,
          validUntil: new Date("2099-12-31T00:00:00Z"),
          category: "Latin",
          clubName: "Test",
          userId: u.id,
        },
      });
    }
    return u;
  };

  /** A requester, a partner of the same club and the club's account. */
  const setup = async () => {
    const c = await club();
    const requester = await user(c.id, UserRole.LICENSEE);
    const number = `T-${randomUUID().slice(0, 8)}`;
    const partner = await user(c.id, UserRole.LICENSEE, number);
    const organiser = await user(c.id, UserRole.CLUB);
    return { club: c, requester, partner, number, organiser };
  };

  it("two parallel requests with one number make one open request", async () => {
    const { requester, number } = await setup();

    const [a, b] = await Promise.all([
      service.create(requester.id, number),
      service.create(requester.id, number),
    ]);

    expect(a.id).toBe(b.id);
    expect(
      await prisma.partnerRequest.count({
        where: { requesterId: requester.id },
      }),
    ).toBe(1);
  });

  it("an adult's request to a minor looks like one to an unknown number and never reaches the minor", async () => {
    const { club: c, requester } = await setup();
    const number = `T-${randomUUID().slice(0, 8)}`;
    const birthDate = new Date();
    birthDate.setUTCFullYear(birthDate.getUTCFullYear() - 15);
    const minor = await user(c.id, UserRole.LICENSEE, number, birthDate);

    const toMinor = await service.create(requester.id, number);
    const toUnknown = await service.create(
      requester.id,
      `T-${randomUUID().slice(0, 8)}`,
    );

    expect(Object.keys(toMinor)).toEqual(Object.keys(toUnknown));
    expect(toMinor.status).toBe(toUnknown.status);
    const rows = await prisma.partnerRequest.findMany({
      where: { requesterId: requester.id },
      select: { partnerId: true },
      take: 10,
    });
    expect(rows).toEqual([{ partnerId: null }, { partnerId: null }]);
    expect(
      await prisma.notification.count({ where: { userId: minor.id } }),
    ).toBe(0);
  });

  it("a request between minors is closed once the requester has come of age", async () => {
    const c = await club();
    const yearsAgo = (years: number) => {
      const d = new Date();
      d.setUTCFullYear(d.getUTCFullYear() - years);
      return d;
    };
    const number = `T-${randomUUID().slice(0, 8)}`;
    const requester = await user(
      c.id,
      UserRole.LICENSEE,
      undefined,
      yearsAgo(17),
    );
    const partner = await user(c.id, UserRole.LICENSEE, number, yearsAgo(15));
    const { id } = await service.create(requester.id, number);
    await prisma.user.update({
      where: { id: requester.id },
      data: { birthDate: yearsAgo(18) },
    });

    await expect(service.respond(partner.id, id, true)).resolves.toEqual({
      id,
      status: PartnerRequestStatus.CANCELLED,
    });
    expect(
      await prisma.notification.count({ where: { userId: requester.id } }),
    ).toBe(0);
  });

  it("two parallel club validations create one couple, the other gets 409", async () => {
    const { requester, partner, number, organiser } = await setup();
    const { id } = await service.create(requester.id, number);
    await service.respond(partner.id, id, true);

    const outcomes = await Promise.allSettled([
      service.validate(organiser.id, id, true),
      service.validate(organiser.id, id, true),
    ]);

    expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    const rejected = outcomes.find((o) => o.status === "rejected");
    expect((rejected as PromiseRejectedResult).reason).toBeInstanceOf(
      ConflictException,
    );
    const couples = await prisma.partnership.findMany({
      where: { user1Id: { in: [requester.id, partner.id] } },
      select: { id: true, status: true },
      take: 10,
    });
    expect(couples).toHaveLength(1);
    expect(couples[0].status).toBe(PartnershipStatus.ACTIVE);
    const request = await prisma.partnerRequest.findUniqueOrThrow({
      where: { id },
      select: { status: true, partnershipId: true },
    });
    expect(request).toEqual({
      status: PartnerRequestStatus.ACCEPTED,
      partnershipId: couples[0].id,
    });
  });

  it("a couple refused by the club checks leaves the request with the club", async () => {
    const { club: c, requester, partner, number, organiser } = await setup();
    const { id } = await service.create(requester.id, number);
    await service.respond(partner.id, id, true);
    // An active couple already exists between them.
    const [user1Id, user2Id] = [requester.id, partner.id].sort();
    await prisma.partnership.create({
      data: { clubId: c.id, user1Id, user2Id },
    });

    await expect(service.validate(organiser.id, id, true)).rejects.toThrow(
      "Un couple actif existe déjà",
    );

    // The claim was rolled back with the transaction.
    const request = await prisma.partnerRequest.findUniqueOrThrow({
      where: { id },
      select: { status: true, partnershipId: true, clubRespondedAt: true },
    });
    expect(request).toEqual({
      status: PartnerRequestStatus.PENDING_CLUB,
      partnershipId: null,
      clubRespondedAt: null,
    });
  });

  describe("crossed requests (#1134)", () => {
    /** A asked B and B asked A; two clubs for an inter-club couple. */
    const crossed = async (interClub: boolean) => {
      const clubA = await club();
      const clubB = interClub ? await club() : clubA;
      const numberA = `T-${randomUUID().slice(0, 8)}`;
      const numberB = `T-${randomUUID().slice(0, 8)}`;
      const a = await user(clubA.id, UserRole.LICENSEE, numberA);
      const b = await user(clubB.id, UserRole.LICENSEE, numberB);
      const organiserA = await user(clubA.id, UserRole.CLUB);
      const organiserB = interClub
        ? await user(clubB.id, UserRole.CLUB)
        : organiserA;
      const fromA = await service.create(a.id, numberB);
      const fromB = await service.create(b.id, numberA);
      return { a, b, organiserA, organiserB, fromA, fromB };
    };
    const row = (id: string) =>
      prisma.partnerRequest.findUniqueOrThrow({
        where: { id },
        select: { status: true, partnershipId: true },
      });

    it("one club: listed once, and the validation leaves nothing to decide", async () => {
      const { a, b, organiserA, fromA, fromB } = await crossed(false);
      await service.respond(b.id, fromA.id, true);
      await service.respond(a.id, fromB.id, true);

      const listed = await queries.getForClub(organiserA.id);
      expect(listed.map((r) => r.id)).toEqual([fromA.id]);

      const { partnershipId } = await service.validate(
        organiserA.id,
        fromA.id,
        true,
      );
      expect(await queries.getForClub(organiserA.id)).toEqual([]);
      expect(await row(fromB.id)).toEqual({
        status: PartnerRequestStatus.ACCEPTED,
        partnershipId,
      });
    });

    it("one club: a refusal closes both", async () => {
      const { a, b, organiserA, fromA, fromB } = await crossed(false);
      await service.respond(b.id, fromA.id, true);
      await service.respond(a.id, fromB.id, true);

      await service.validate(organiserA.id, fromA.id, false);

      expect(await queries.getForClub(organiserA.id)).toEqual([]);
      expect((await row(fromB.id)).status).toBe(
        PartnerRequestStatus.REJECTED_BY_CLUB,
      );
    });

    it("two clubs: the couple closes the request waiting in the other club", async () => {
      const { a, b, organiserA, organiserB, fromA, fromB } =
        await crossed(true);
      await service.respond(b.id, fromA.id, true);
      await service.respond(a.id, fromB.id, true);
      expect(await queries.getForClub(organiserB.id)).toHaveLength(1);

      await service.validate(organiserA.id, fromA.id, true);

      expect(await queries.getForClub(organiserB.id)).toEqual([]);
    });

    it("a request the other dancer had not answered yet is closed too", async () => {
      const { a, b, organiserA, fromA, fromB } = await crossed(false);
      await service.respond(b.id, fromA.id, true);

      await service.validate(organiserA.id, fromA.id, true);

      expect((await queries.getMine(a.id)).received).toEqual([]);
      expect((await row(fromB.id)).status).toBe(PartnerRequestStatus.CANCELLED);
    });

    it("a couple declared by the club closes an open request the same way whatever the partner's age", async () => {
      const c = await club();
      const organiser = await user(c.id, UserRole.CLUB);
      const statusFor = async (birthDate: Date) => {
        const number = `T-${randomUUID().slice(0, 8)}`;
        const requester = await user(c.id, UserRole.LICENSEE);
        const partner = await user(c.id, UserRole.LICENSEE, number, birthDate);
        const { id } = await service.create(requester.id, number);
        await partnerships.createPartnership(organiser.id, {
          user1Id: requester.id,
          user2Id: partner.id,
        });
        const { sent } = await queries.getMine(requester.id);
        return sent.map((r) => ({
          same: r.id === id,
          status: r.status,
          partner: r.partner,
        }));
      };
      const minorBirthDate = new Date();
      minorBirthDate.setUTCFullYear(minorBirthDate.getUTCFullYear() - 15);

      const toMinor = await statusFor(minorBirthDate);

      expect(toMinor).toEqual([
        { same: true, status: PartnerRequestStatus.CANCELLED, partner: null },
      ]);
      expect(await statusFor(new Date("1990-01-01T00:00:00Z"))).toEqual(
        toMinor,
      );
    });
  });

  it("purges closed requests after 30 days and unanswered ones after 90 (#1135)", async () => {
    const { club: c, requester, partner } = await setup();
    const now = new Date();
    const requestAged = async (status: PartnerRequestStatus, days: number) => {
      const { id } = await prisma.partnerRequest.create({
        data: {
          requesterId: requester.id,
          partnerId: partner.id,
          partnerLicenseNumber: `T-${randomUUID().slice(0, 8)}`,
          clubId: c.id,
          status,
          updatedAt: new Date(now.getTime() - days * 24 * 60 * 60 * 1000),
        },
      });
      return id;
    };
    for (const closed of [
      PartnerRequestStatus.ACCEPTED,
      PartnerRequestStatus.CANCELLED,
      PartnerRequestStatus.DECLINED_BY_PARTNER,
      PartnerRequestStatus.REJECTED_BY_CLUB,
    ]) {
      await requestAged(closed, 31);
    }
    await requestAged(PartnerRequestStatus.PENDING_PARTNER, 91);
    await requestAged(PartnerRequestStatus.PENDING_CLUB, 91);
    const kept = [
      await requestAged(PartnerRequestStatus.CANCELLED, 29),
      await requestAged(PartnerRequestStatus.PENDING_PARTNER, 89),
      await requestAged(PartnerRequestStatus.PENDING_CLUB, 89),
    ];

    await moduleRef.get(PartnerRequestRetentionService).purge(now);

    const left = await prisma.partnerRequest.findMany({
      where: { requesterId: requester.id },
      select: { id: true },
    });
    expect(left.map((r) => r.id).sort()).toEqual([...kept].sort());
  });
});

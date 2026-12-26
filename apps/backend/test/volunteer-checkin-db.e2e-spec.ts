import { INestApplication } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Test, TestingModule } from "@nestjs/testing";
import {
  CompetitionStatus,
  RegistrationStatus,
  UserRole,
} from "@prisma/client";
import request from "supertest";
import { AppModule } from "./../src/app.module";
import { PrismaService } from "./../src/prisma/prisma.service";
import { RedisService } from "./../src/redis/redis.service";
import { hashToken } from "./../src/utils/token-hash.util";
import { applyE2EOverrides, configureTestApp } from "./test-app.factory";

describe("Volunteer Check-in (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwtService: JwtService;
  let organizerToken: string;
  let otherClubToken: string;
  let staffToken: string;
  let userToken: string;
  let competitionId: string;
  let participantId: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await applyE2EOverrides(
      Test.createTestingModule({
        imports: [AppModule],
      })
        .overrideProvider(RedisService)
        .useValue({
          get: jest.fn().mockResolvedValue(null),
          set: jest.fn().mockResolvedValue(undefined),
          delete: jest.fn().mockResolvedValue(undefined),
          deleteByPattern: jest.fn().mockResolvedValue(undefined),
          keys: jest.fn().mockResolvedValue([]),
          exists: jest.fn().mockResolvedValue(false),
          isAvailable: jest.fn().mockReturnValue(false),
          getClient: jest.fn().mockReturnValue(null),
          onModuleDestroy: jest.fn(),
        }),
    ).compile();

    app = moduleFixture.createNestApplication();
    await configureTestApp(app);
    await app.init();
    prisma = moduleFixture.get<PrismaService>(PrismaService);
    jwtService = moduleFixture.get<JwtService>(JwtService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    // Clean DB (FK-safe order: children first)
    await prisma.volunteerToken.deleteMany();
    await prisma.result.deleteMany();
    await prisma.scheduleItem.deleteMany();
    await prisma.registration.deleteMany();
    await prisma.event.deleteMany();
    await prisma.competition.deleteMany();
    await prisma.passwordResetToken.deleteMany();
    await prisma.refreshToken.deleteMany();
    await prisma.notification.deleteMany();
    await prisma.license.deleteMany();
    await prisma.user.deleteMany();

    // Clubs, linked by id as real CLUB accounts are (organiser rights are
    // decided on club ids, #625). Reused across runs: names stay unique.
    const clubNamed = async (name: string) =>
      (await prisma.club.findFirst({
        where: { name },
        select: { id: true },
      })) ??
      (await prisma.club.create({ data: { name }, select: { id: true } }));
    const organizerClub = await clubNamed("Club Organisateur");
    const otherClubRow = await clubNamed("Autre Club");

    // Create Organizer
    const organizer = await prisma.user.create({
      data: {
        email: "organizer@ffd.com",
        password: "hash",
        firstName: "Org",
        lastName: "Anizer",
        role: UserRole.CLUB,
        clubName: "Club Organisateur",
        clubId: organizerClub.id,
      },
    });
    organizerToken = jwtService.sign({
      sub: organizer.id,
      email: organizer.email,
      role: organizer.role,
    });

    // CLUB account of a club that does not organize the competition
    const otherClub = await prisma.user.create({
      data: {
        email: "other.club@ffd.com",
        password: "hash",
        firstName: "Other",
        lastName: "Club",
        role: UserRole.CLUB,
        clubName: "Autre Club",
        clubId: otherClubRow.id,
      },
    });
    otherClubToken = jwtService.sign({
      sub: otherClub.id,
      email: otherClub.email,
      role: otherClub.role,
    });

    const staff = await prisma.user.create({
      data: {
        email: "staff@ffd.com",
        password: "hash",
        firstName: "Staff",
        lastName: "Member",
        role: UserRole.STAFF,
      },
    });
    staffToken = jwtService.sign({
      sub: staff.id,
      email: staff.email,
      role: staff.role,
    });

    // Create Normal User
    const user = await prisma.user.create({
      data: {
        email: "user@ffd.com",
        password: "hash",
        firstName: "Normal",
        lastName: "User",
        role: UserRole.LICENSEE,
      },
    });
    userToken = jwtService.sign({
      sub: user.id,
      email: user.email,
      role: user.role,
    });

    // Create Participant
    const participant = await prisma.user.create({
      data: {
        email: "participant@ffd.com",
        password: "hash",
        firstName: "Parti",
        lastName: "Cipant",
        role: UserRole.LICENSEE,
      },
    });
    participantId = participant.id;

    // Create Competition and Event
    const comp = await prisma.competition.create({
      data: {
        title: "Volunteer Test Comp",
        date: new Date(),
        location: "Paris",
        status: CompetitionStatus.UPCOMING,
        organizer: "Club Organisateur",
        organizerClubId: organizerClub.id,
      },
    });
    competitionId = comp.id;

    const event = await prisma.event.create({
      data: {
        competitionId: comp.id,
        category: "Latin",
        ageGroup: "Adult",
        eventType: "COUPLE",
      },
    });

    // Register Participant
    await prisma.registration.create({
      data: {
        eventId: event.id,
        userId: participantId,
        partnerName: "Partenaire Test",
        status: RegistrationStatus.CONFIRMED,
        feePaid: true,
      },
    });
  });

  describe("Post /competitions/:id/volunteer/token", () => {
    it("should allow organizer to generate volunteer token", async () => {
      const response = await request(
        app.getHttpServer() as Parameters<typeof request>[0],
      )
        .post(`/api/v1/competitions/${competitionId}/volunteer/token`)
        .set("Authorization", `Bearer ${organizerToken}`)
        .send({ name: "Bénévole 1" })
        .expect(201);

      expect(response.body.token).toBeDefined();
      expect(response.body.competitionId).toBe(competitionId);
      expect(response.body.name).toBe("Bénévole 1");
      expect(response.body.accessUrl).toContain(response.body.token);
    });

    it("should NOT allow normal user to generate volunteer token", async () => {
      const response = await request(
        app.getHttpServer() as Parameters<typeof request>[0],
      )
        .post(`/api/v1/competitions/${competitionId}/volunteer/token`)
        .set("Authorization", `Bearer ${userToken}`)
        .send({ name: "Bénévole 1" });

      if (response.status !== 403) {
        console.warn("UNEXPECTED STATUS:", response.status, response.body);
      }
      expect(response.status).toBe(403);
    });

    it("should NOT allow a club that does not organize the competition", async () => {
      await request(app.getHttpServer() as Parameters<typeof request>[0])
        .post(`/api/v1/competitions/${competitionId}/volunteer/token`)
        .set("Authorization", `Bearer ${otherClubToken}`)
        .send({ name: "Bénévole 1" })
        .expect(403);

      expect(await prisma.volunteerToken.count()).toBe(0);
    });

    it("should allow staff to generate a volunteer token", async () => {
      await request(app.getHttpServer() as Parameters<typeof request>[0])
        .post(`/api/v1/competitions/${competitionId}/volunteer/token`)
        .set("Authorization", `Bearer ${staffToken}`)
        .send({ name: "Bénévole 1" })
        .expect(201);
    });
  });

  describe("Post /competitions/:id/checkin", () => {
    it("should allow the organizing club to check a participant in", async () => {
      const response = await request(
        app.getHttpServer() as Parameters<typeof request>[0],
      )
        .post(`/api/v1/competitions/${competitionId}/checkin`)
        .set("Authorization", `Bearer ${organizerToken}`)
        .send({ qrData: participantId })
        .expect(201);

      expect(response.body.registrations[0].status).toBe("SUCCESS");
    });

    it("should allow staff to check a participant in", async () => {
      await request(app.getHttpServer() as Parameters<typeof request>[0])
        .post(`/api/v1/competitions/${competitionId}/checkin`)
        .set("Authorization", `Bearer ${staffToken}`)
        .send({ qrData: participantId })
        .expect(201);
    });

    it("should NOT allow a club that does not organize the competition", async () => {
      await request(app.getHttpServer() as Parameters<typeof request>[0])
        .post(`/api/v1/competitions/${competitionId}/checkin`)
        .set("Authorization", `Bearer ${otherClubToken}`)
        .send({ qrData: participantId })
        .expect(403);
    });

    it("should NOT allow a licensee", async () => {
      await request(app.getHttpServer() as Parameters<typeof request>[0])
        .post(`/api/v1/competitions/${competitionId}/checkin`)
        .set("Authorization", `Bearer ${userToken}`)
        .send({ qrData: participantId })
        .expect(403);

      const reg = await prisma.registration.findFirst({
        where: { userId: participantId },
      });
      expect(reg?.checkedIn).toBe(false);
    });
  });

  describe("Entrance list for a scanner without network (#1365)", () => {
    const http = () =>
      request(app.getHttpServer() as Parameters<typeof request>[0]);
    const list = (token: string) =>
      http()
        .get(`/api/v1/competitions/${competitionId}/checkin/list`)
        .set("Authorization", `Bearer ${token}`);
    let licenseId: string;

    beforeEach(async () => {
      const license = await prisma.license.create({
        data: {
          number: "FFD-LIST-1",
          validUntil: new Date(Date.now() + 86_400_000),
          category: "Adult",
          clubName: "Club Organisateur",
          userId: participantId,
        },
      });
      licenseId = license.id;
    });

    it("gives the organizer and staff licence ids, and nothing that names anyone", async () => {
      for (const token of [organizerToken, staffToken]) {
        const { body } = await list(token).expect(200);
        expect(body).toEqual({
          paid: [licenseId],
          unpaid: [],
          generatedAt: expect.any(String),
          expiresAt: expect.any(String),
        });
      }
    });

    it("refuses another club, a licensee and anonymous", async () => {
      await list(otherClubToken).expect(403);
      await list(userToken).expect(403);
      await http()
        .get(`/api/v1/competitions/${competitionId}/checkin/list`)
        .expect(401);
    });

    it("gives it to a valid volunteer link only", async () => {
      const { body: link } = await http()
        .post(`/api/v1/competitions/${competitionId}/volunteer/token`)
        .set("Authorization", `Bearer ${organizerToken}`)
        .send({ name: "Bénévole 1" })
        .expect(201);
      const { body } = await http()
        .post("/api/v1/competitions/checkin/volunteer/list")
        .send({ competitionId, token: link.token })
        .expect(200);
      expect(body.paid).toEqual([licenseId]);
      await http()
        .post("/api/v1/competitions/checkin/volunteer/list")
        .send({ competitionId, token: "wrong" })
        .expect(401);
    });
  });

  describe("Post /competitions/checkin/volunteer", () => {
    it("should NOT accept a token issued for another competition", async () => {
      const otherComp = await prisma.competition.create({
        data: {
          title: "Other Comp",
          date: new Date(),
          location: "Lyon",
          status: CompetitionStatus.UPCOMING,
        },
      });
      await prisma.volunteerToken.create({
        data: {
          token: hashToken("other-comp-token"),
          competitionId: otherComp.id,
          expiresAt: new Date(Date.now() + 3600000),
          name: "Bénévole",
        },
      });

      await request(app.getHttpServer() as Parameters<typeof request>[0])
        .post("/api/v1/competitions/checkin/volunteer")
        .send({
          competitionId,
          token: "other-comp-token",
          qrData: participantId,
        })
        .expect(401);
    });

    it("should allow check-in with a valid volunteer token", async () => {
      // 1. Generate token
      await prisma.volunteerToken.create({
        data: {
          token: hashToken("valid-token"),
          competitionId,
          expiresAt: new Date(Date.now() + 3600000),
          name: "Bénévole",
        },
      });

      // 2. Perform check-in
      const response = await request(
        app.getHttpServer() as Parameters<typeof request>[0],
      )
        .post("/api/v1/competitions/checkin/volunteer")
        .send({
          competitionId,
          token: "valid-token",
          qrData: participantId,
        })
        .expect(201);

      expect(response.body.user.firstName).toBe("Parti");
      expect(response.body.registrations[0].status).toBe("SUCCESS");

      // 3. Verify in DB
      const reg = await prisma.registration.findFirst({
        where: { userId: participantId },
      });
      expect(reg?.checkedIn).toBe(true);
    });

    it("stores only the hash of a generated token, which then works end to end", async () => {
      const generated = await request(
        app.getHttpServer() as Parameters<typeof request>[0],
      )
        .post(`/api/v1/competitions/${competitionId}/volunteer/token`)
        .set("Authorization", `Bearer ${organizerToken}`)
        .send({ name: "Bénévole 1" })
        .expect(201);
      const plainToken = generated.body.token as string;

      const stored = await prisma.volunteerToken.findMany({
        select: { token: true },
        take: 10,
      });
      expect(stored).toEqual([{ token: hashToken(plainToken) }]);
      expect(stored[0].token).not.toBe(plainToken);

      await request(app.getHttpServer() as Parameters<typeof request>[0])
        .post("/api/v1/competitions/checkin/volunteer")
        .send({ competitionId, token: plainToken, qrData: participantId })
        .expect(201);
    });

    it("should NOT accept the stored hash as a token", async () => {
      await prisma.volunteerToken.create({
        data: {
          token: hashToken("valid-token"),
          competitionId,
          expiresAt: new Date(Date.now() + 3600000),
          name: "Bénévole",
        },
      });

      await request(app.getHttpServer() as Parameters<typeof request>[0])
        .post("/api/v1/competitions/checkin/volunteer")
        .send({
          competitionId,
          token: hashToken("valid-token"),
          qrData: participantId,
        })
        .expect(401);
    });

    it("should NOT allow check-in with an invalid token", async () => {
      await request(app.getHttpServer() as Parameters<typeof request>[0])
        .post("/api/v1/competitions/checkin/volunteer")
        .send({
          competitionId,
          token: "invalid-token",
          qrData: participantId,
        })
        .expect(401);
    });

    it("should NOT allow check-in with an expired token", async () => {
      await prisma.volunteerToken.create({
        data: {
          token: hashToken("expired-token"),
          competitionId,
          expiresAt: new Date(Date.now() - 3600000),
          name: "Bénévole",
        },
      });

      await request(app.getHttpServer() as Parameters<typeof request>[0])
        .post("/api/v1/competitions/checkin/volunteer")
        .send({
          competitionId,
          token: "expired-token",
          qrData: participantId,
        })
        .expect(401);
    });
  });
});

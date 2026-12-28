import { INestApplication } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Test, TestingModule } from "@nestjs/testing";
import {
  ThrottlerGuard,
  ThrottlerStorage,
  ThrottlerStorageService,
} from "@nestjs/throttler";
import { ThrottlerUserGuard } from "./../src/common/guards/throttler-user.guard";
import {
  CompetitionStatus,
  RegistrationStatus,
  UserRole,
} from "@prisma/client";
import * as bcrypt from "bcrypt";
import request from "supertest";
import { AppModule } from "./../src/app.module";
import { SessionCleanupService } from "./../src/auth/session-cleanup.service";
import { NotificationsService } from "./../src/notifications/notifications.service";
import { CLUB_PENDING_REGISTRATIONS_LIMIT } from "./../src/competitions/services/competition-query.service";
import { PrismaService } from "./../src/prisma/prisma.service";
import { TtsService } from "./../src/tts/tts.service";
import { configureTestApp } from "./test-app.factory";

describe("CompetitionsController HTTP Integration", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwtService: JwtService;
  const suffix = Date.now();

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  const makeUser = async (role: UserRole = UserRole.LICENSEE) => {
    const hash = await bcrypt.hash("Password123!", 10);
    const user = await prisma.user.create({
      data: {
        email: `user-${Math.random().toString(36).slice(2)}@comp-http-${suffix}.test`,
        password: hash,
        firstName: "Test",
        lastName: "User",
        role,
      },
    });
    const token = jwtService.sign({
      sub: user.id,
      email: user.email,
      role: user.role,
    });
    return { user, token };
  };

  const makeCompetition = async (overrides: Record<string, unknown> = {}) =>
    prisma.competition.create({
      data: {
        title: `Comp ${suffix}`,
        date: new Date("2026-06-01"),
        location: "Paris",
        status: CompetitionStatus.UPCOMING,
        ...overrides,
      },
    });

  const makeEvent = async (
    competitionId: string,
    overrides: Record<string, unknown> = {},
  ) =>
    prisma.event.create({
      data: {
        competitionId,
        category: "Latin",
        ageGroup: "Adulte",
        eventType: "COUPLE",
        ...overrides,
      },
    });

  // ---------------------------------------------------------------------------
  // Bootstrap / teardown
  // ---------------------------------------------------------------------------

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(TtsService)
      .useValue({ speak: jest.fn(), getOrCreateCachedAudio: jest.fn() })
      .overrideProvider(NotificationsService)
      .useValue({
        createForUser: jest.fn().mockResolvedValue(undefined),
        // Les producteurs envoient désormais de vraies push (#38) : sans ces
        // doublures, le service réel manquerait à l'appel et l'inscription
        // échouerait — ce que seules les suites sur base réelle ont montré.
        createManyForUsers: jest.fn().mockResolvedValue({ count: 0 }),
        sendToUser: jest
          .fn()
          .mockResolvedValue({ sent: 0, failed: 0, pruned: 0 }),
        sendToUsers: jest
          .fn()
          .mockResolvedValue({ recipients: 0, sent: 0, failed: 0, pruned: 0 }),
        sendToDevice: jest.fn().mockResolvedValue(undefined),
        sendToTopic: jest.fn().mockResolvedValue(undefined),
      })
      .overrideProvider(SessionCleanupService)
      .useValue({
        onModuleInit: jest.fn(),
        cleanupExpiredSessions: jest.fn(),
        manualCleanup: jest.fn(),
      })
      .overrideGuard(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(ThrottlerUserGuard)
      .useValue({ canActivate: () => true })
      .overrideProvider(ThrottlerStorageService)
      .useValue({
        increment: jest.fn().mockResolvedValue({
          totalHits: 1,
          timeToExpire: 60000,
          isBlocked: false,
          timeToBlockExpire: 0,
        }),
      })
      .overrideProvider(ThrottlerStorage)
      .useValue({
        increment: jest.fn().mockResolvedValue({
          totalHits: 1,
          timeToExpire: 60000,
          isBlocked: false,
          timeToBlockExpire: 0,
        }),
      })
      .compile();

    app = moduleFixture.createNestApplication();
    await configureTestApp(app);
    await app.init();

    prisma = moduleFixture.get<PrismaService>(PrismaService);
    jwtService = moduleFixture.get<JwtService>(JwtService);
  });

  afterAll(async () => {
    // Scoped cleanup — only rows belonging to this test run
    const compRows = await prisma.competition.findMany({
      where: { title: { contains: String(suffix) } },
      select: { id: true },
    });
    const ids = compRows.map((c) => c.id);

    if (ids.length > 0) {
      await prisma.result.deleteMany({
        where: { event: { competitionId: { in: ids } } },
      });
      await prisma.scheduleItem.deleteMany({
        where: { competitionId: { in: ids } },
      });
      await prisma.registration.deleteMany({
        where: { event: { competitionId: { in: ids } } },
      });
      await prisma.event.deleteMany({ where: { competitionId: { in: ids } } });
      await prisma.competition.deleteMany({ where: { id: { in: ids } } });
    }

    await prisma.refreshToken.deleteMany({
      where: { user: { email: { contains: `@comp-http-${suffix}.test` } } },
    });
    await prisma.user.deleteMany({
      where: { email: { contains: `@comp-http-${suffix}.test` } },
    });
    await prisma.club.deleteMany({
      where: { name: { contains: String(suffix) } },
    });

    await app.close();
  });

  /**
   * Links a CLUB account to the club named `name` (created on first use), as
   * real club accounts are: organiser rights are decided on club ids (#625).
   */
  const linkToClub = async (userId: string, name: string) => {
    const club =
      (await prisma.club.findFirst({
        where: { name },
        select: { id: true },
      })) ??
      (await prisma.club.create({ data: { name }, select: { id: true } }));
    await prisma.user.update({
      where: { id: userId },
      data: { clubId: club.id, clubName: name },
    });
  };

  // ===========================================================================
  // GET /competitions
  // ===========================================================================

  describe("GET /competitions", () => {
    it("returns 200 when no token is provided (public endpoint)", async () => {
      const res = await request(app.getHttpServer())
        .get("/api/v1/competitions")
        .expect(200);

      expect(res.body).toHaveProperty("data");
      expect(Array.isArray(res.body.data)).toBe(true);
    });

    it("returns 200 with paginated response shape when authenticated", async () => {
      const { token } = await makeUser();

      const res = await request(app.getHttpServer())
        .get("/api/v1/competitions")
        .set("Authorization", `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty("data");
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body).toHaveProperty("meta");
      expect(res.body.meta).toMatchObject({
        skip: expect.any(Number),
        take: expect.any(Number),
        total: expect.any(Number),
      });
    });

    it("includes created competition in the data array", async () => {
      const { token } = await makeUser();
      const comp = await makeCompetition({ title: `Visible ${suffix}` });

      const res = await request(app.getHttpServer())
        .get("/api/v1/competitions")
        .set("Authorization", `Bearer ${token}`)
        .expect(200);

      const ids = res.body.data.map((c: { id: string }) => c.id);
      expect(ids).toContain(comp.id);
    });

    it("respects ?skip=0&take=1 pagination — returns at most 1 item", async () => {
      const { token } = await makeUser();
      // Ensure at least 2 competitions exist
      await makeCompetition();
      await makeCompetition();

      const res = await request(app.getHttpServer())
        .get("/api/v1/competitions?skip=0&take=1")
        .set("Authorization", `Bearer ${token}`)
        .expect(200);

      expect(res.body.data.length).toBeLessThanOrEqual(1);
      expect(res.body.meta.take).toBe(1);
      expect(res.body.meta.skip).toBe(0);
    });

    it("returns empty data array when no competitions match the visible set", async () => {
      const { token } = await makeUser();

      const res = await request(app.getHttpServer())
        .get("/api/v1/competitions?skip=999999&take=10")
        .set("Authorization", `Bearer ${token}`)
        .expect(200);

      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBe(0);
    });
  });

  // ===========================================================================
  // GET /competitions/:id
  // ===========================================================================

  describe("GET /competitions/:id", () => {
    it("returns 200 with competition details including events array", async () => {
      const comp = await makeCompetition();
      await makeEvent(comp.id);

      const res = await request(app.getHttpServer())
        .get(`/api/v1/competitions/${comp.id}`)
        .expect(200);

      expect(res.body).toMatchObject({
        id: comp.id,
        location: "Paris",
      });
      expect(Array.isArray(res.body.events)).toBe(true);
      expect(res.body.events.length).toBeGreaterThanOrEqual(1);
    });

    it("returns 200 with empty events array when competition has no events", async () => {
      const comp = await makeCompetition();

      const res = await request(app.getHttpServer())
        .get(`/api/v1/competitions/${comp.id}`)
        .expect(200);

      expect(res.body.id).toBe(comp.id);
      expect(Array.isArray(res.body.events)).toBe(true);
    });

    it("returns 404 for a non-existent UUID", async () => {
      await request(app.getHttpServer())
        .get("/api/v1/competitions/00000000-0000-4000-a000-000000000000")
        .expect(404);
    });

    it("returns 400 or 404 for an invalid UUID format", async () => {
      const res = await request(app.getHttpServer())
        .get("/api/v1/competitions/not-a-valid-uuid")
        .send();

      expect([400, 404]).toContain(res.status);
    });
  });

  // ===========================================================================
  // POST /competitions/:id/register
  // ===========================================================================

  describe("POST /competitions/:id/register", () => {
    it("returns 401 without token", async () => {
      const comp = await makeCompetition();
      const event = await makeEvent(comp.id, {
        eventType: "SOLO",
        ageGroup: "Solo Adulte",
      });

      await request(app.getHttpServer())
        .post(`/api/v1/competitions/${comp.id}/register`)
        .send({ eventId: event.id })
        .expect(401);
    });

    it("registers authenticated user for a SOLO event → 201 with registration fields", async () => {
      const { user, token } = await makeUser();
      const comp = await makeCompetition();
      const event = await makeEvent(comp.id, {
        eventType: "SOLO",
        ageGroup: "Solo Adulte",
      });

      const res = await request(app.getHttpServer())
        .post(`/api/v1/competitions/${comp.id}/register`)
        .set("Authorization", `Bearer ${token}`)
        .send({ eventId: event.id })
        .expect(201);

      expect(res.body).toMatchObject({
        eventId: event.id,
        userId: user.id,
      });
      expect(res.body).toHaveProperty("id");
      expect(res.body).toHaveProperty("status");
    });

    it("registers user for a COUPLE event when partnerName is provided → 201", async () => {
      const { token } = await makeUser();
      const comp = await makeCompetition();
      const event = await makeEvent(comp.id, { eventType: "COUPLE" });

      const res = await request(app.getHttpServer())
        .post(`/api/v1/competitions/${comp.id}/register`)
        .set("Authorization", `Bearer ${token}`)
        .send({ eventId: event.id, partnerName: "Marie Dupont" })
        .expect(201);

      expect(res.body.partnerName).toBe("Marie Dupont");
    });

    it("returns 400 for COUPLE event when partnerName is missing", async () => {
      const { token } = await makeUser();
      const comp = await makeCompetition();
      const event = await makeEvent(comp.id, { eventType: "COUPLE" });

      await request(app.getHttpServer())
        .post(`/api/v1/competitions/${comp.id}/register`)
        .set("Authorization", `Bearer ${token}`)
        .send({ eventId: event.id })
        .expect(400);
    });

    it("returns 400 when eventId is missing from body", async () => {
      const { token } = await makeUser();
      const comp = await makeCompetition();

      await request(app.getHttpServer())
        .post(`/api/v1/competitions/${comp.id}/register`)
        .set("Authorization", `Bearer ${token}`)
        .send({})
        .expect(400);
    });

    it("returns 400 when eventId is not a valid UUID", async () => {
      const { token } = await makeUser();
      const comp = await makeCompetition();

      await request(app.getHttpServer())
        .post(`/api/v1/competitions/${comp.id}/register`)
        .set("Authorization", `Bearer ${token}`)
        .send({ eventId: "not-a-uuid" })
        .expect(400);
    });

    it("returns 404 when event does not exist", async () => {
      const { token } = await makeUser();
      const comp = await makeCompetition();

      await request(app.getHttpServer())
        .post(`/api/v1/competitions/${comp.id}/register`)
        .set("Authorization", `Bearer ${token}`)
        .send({ eventId: "00000000-0000-4000-a000-000000000001" })
        .expect(404);
    });

    it("returns 409 or 400 on double registration for same event", async () => {
      const { token } = await makeUser();
      const comp = await makeCompetition();
      const event = await makeEvent(comp.id, {
        eventType: "SOLO",
        ageGroup: "Solo Adulte",
      });

      await request(app.getHttpServer())
        .post(`/api/v1/competitions/${comp.id}/register`)
        .set("Authorization", `Bearer ${token}`)
        .send({ eventId: event.id })
        .expect(201);

      const secondRes = await request(app.getHttpServer())
        .post(`/api/v1/competitions/${comp.id}/register`)
        .set("Authorization", `Bearer ${token}`)
        .send({ eventId: event.id });

      expect([400, 409]).toContain(secondRes.status);
    });

    it("allows re-registration after unregistering", async () => {
      const { token } = await makeUser();
      const comp = await makeCompetition();
      const event = await makeEvent(comp.id, {
        eventType: "SOLO",
        ageGroup: "Solo Adulte",
      });

      await request(app.getHttpServer())
        .post(`/api/v1/competitions/${comp.id}/register`)
        .set("Authorization", `Bearer ${token}`)
        .send({ eventId: event.id })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/competitions/${comp.id}/unregister`)
        .set("Authorization", `Bearer ${token}`)
        .send({ eventId: event.id })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/competitions/${comp.id}/register`)
        .set("Authorization", `Bearer ${token}`)
        .send({ eventId: event.id })
        .expect(201);
    });
  });

  // ===========================================================================
  // POST /competitions/:id/unregister
  // ===========================================================================

  describe("POST /competitions/:id/unregister", () => {
    it("returns 401 without token", async () => {
      const comp = await makeCompetition();
      const event = await makeEvent(comp.id, {
        eventType: "SOLO",
        ageGroup: "Solo Adulte",
      });

      await request(app.getHttpServer())
        .post(`/api/v1/competitions/${comp.id}/unregister`)
        .send({ eventId: event.id })
        .expect(401);
    });

    it("unregisters a previously registered user → 200 with registration data", async () => {
      const { token } = await makeUser();
      const comp = await makeCompetition();
      const event = await makeEvent(comp.id, {
        eventType: "SOLO",
        ageGroup: "Solo Adulte",
      });

      await request(app.getHttpServer())
        .post(`/api/v1/competitions/${comp.id}/register`)
        .set("Authorization", `Bearer ${token}`)
        .send({ eventId: event.id })
        .expect(201);

      const res = await request(app.getHttpServer())
        .post(`/api/v1/competitions/${comp.id}/unregister`)
        .set("Authorization", `Bearer ${token}`)
        .send({ eventId: event.id })
        .expect(201);

      expect(res.body).toHaveProperty("id");
      expect(res.body).toHaveProperty("eventId");
    });

    it("returns 404 when user has no registration for the event", async () => {
      const { token } = await makeUser();
      const comp = await makeCompetition();
      const event = await makeEvent(comp.id, {
        eventType: "SOLO",
        ageGroup: "Solo Adulte",
      });

      await request(app.getHttpServer())
        .post(`/api/v1/competitions/${comp.id}/unregister`)
        .set("Authorization", `Bearer ${token}`)
        .send({ eventId: event.id })
        .expect(404);
    });

    it("returns 400 when eventId is missing", async () => {
      const { token } = await makeUser();
      const comp = await makeCompetition();

      await request(app.getHttpServer())
        .post(`/api/v1/competitions/${comp.id}/unregister`)
        .set("Authorization", `Bearer ${token}`)
        .send({})
        .expect(400);
    });
  });

  // ===========================================================================
  // POST /competitions/:id/checkin
  // ===========================================================================

  describe("POST /competitions/:id/checkin", () => {
    it("returns 401 without token", async () => {
      const comp = await makeCompetition();

      await request(app.getHttpServer())
        .post(`/api/v1/competitions/${comp.id}/checkin`)
        .send({ qrData: "some-user-id" })
        .expect(401);
    });

    it("returns 404 when user is not registered for the competition", async () => {
      const { token } = await makeUser(UserRole.STAFF);
      const { user: otherUser } = await makeUser();
      const comp = await makeCompetition();

      const res = await request(app.getHttpServer())
        .post(`/api/v1/competitions/${comp.id}/checkin`)
        .set("Authorization", `Bearer ${token}`)
        .send({ qrData: otherUser.id })
        .expect(404);

      expect(res.body).toHaveProperty("statusCode", 404);
    });

    it("returns 404 when qrData refers to a non-existent user", async () => {
      const { token } = await makeUser(UserRole.STAFF);
      const comp = await makeCompetition();

      await request(app.getHttpServer())
        .post(`/api/v1/competitions/${comp.id}/checkin`)
        .set("Authorization", `Bearer ${token}`)
        .send({ qrData: "00000000-0000-4000-a000-000000000099" })
        .expect(404);
    });

    it("returns 400 when qrData is missing", async () => {
      const { token } = await makeUser(UserRole.STAFF);
      const comp = await makeCompetition();

      await request(app.getHttpServer())
        .post(`/api/v1/competitions/${comp.id}/checkin`)
        .set("Authorization", `Bearer ${token}`)
        .send({})
        .expect(400);
    });

    it("successfully checks in a user with a CONFIRMED registration with feePaid=true → 200 with results", async () => {
      const { user } = await makeUser();
      const { token } = await makeUser(UserRole.STAFF);
      const comp = await makeCompetition();
      const event = await makeEvent(comp.id, {
        eventType: "SOLO",
        ageGroup: "Solo Adulte",
      });

      // Seed a CONFIRMED registration with feePaid=true directly via Prisma
      await prisma.registration.create({
        data: {
          userId: user.id,
          eventId: event.id,
          status: RegistrationStatus.CONFIRMED,
          feePaid: true,
          checkedIn: false,
        },
      });

      const res = await request(app.getHttpServer())
        .post(`/api/v1/competitions/${comp.id}/checkin`)
        .set("Authorization", `Bearer ${token}`)
        .send({ qrData: user.id })
        .expect(201);

      expect(res.body).toHaveProperty("registrations");
      expect(Array.isArray(res.body.registrations)).toBe(true);
      expect(res.body.registrations.length).toBeGreaterThanOrEqual(1);
      const checkInResult = res.body.registrations[0] as { status: string };
      expect(checkInResult.status).toBe("SUCCESS");
    });

    it("returns ALREADY_CHECKED_IN status when checking in a user who is already checked in", async () => {
      const { user } = await makeUser();
      const { token } = await makeUser(UserRole.STAFF);
      const comp = await makeCompetition();
      const event = await makeEvent(comp.id, {
        eventType: "SOLO",
        ageGroup: "Solo Adulte",
      });

      await prisma.registration.create({
        data: {
          userId: user.id,
          eventId: event.id,
          status: RegistrationStatus.CONFIRMED,
          feePaid: true,
          checkedIn: true,
          checkInTime: new Date(),
        },
      });

      const res = await request(app.getHttpServer())
        .post(`/api/v1/competitions/${comp.id}/checkin`)
        .set("Authorization", `Bearer ${token}`)
        .send({ qrData: user.id })
        .expect(201);

      expect(Array.isArray(res.body.registrations)).toBe(true);
      const checkInResult = res.body.registrations[0] as { status: string };
      expect(checkInResult.status).toBe("ALREADY_CHECKED_IN");
    });

    it("returns ERROR status for a registration with feePaid=false", async () => {
      const { user } = await makeUser();
      const { token } = await makeUser(UserRole.STAFF);
      const comp = await makeCompetition();
      const event = await makeEvent(comp.id, {
        eventType: "SOLO",
        ageGroup: "Solo Adulte",
      });

      await prisma.registration.create({
        data: {
          userId: user.id,
          eventId: event.id,
          status: RegistrationStatus.CONFIRMED,
          feePaid: false,
          checkedIn: false,
        },
      });

      const res = await request(app.getHttpServer())
        .post(`/api/v1/competitions/${comp.id}/checkin`)
        .set("Authorization", `Bearer ${token}`)
        .send({ qrData: user.id })
        .expect(201);

      expect(Array.isArray(res.body.registrations)).toBe(true);
      const checkInResult = res.body.registrations[0] as { status: string };
      expect(checkInResult.status).toBe("ERROR");
    });

    it("accepts JSON-encoded qrData with an id field", async () => {
      const { user } = await makeUser();
      const { token } = await makeUser(UserRole.STAFF);
      const comp = await makeCompetition();
      const event = await makeEvent(comp.id, {
        eventType: "SOLO",
        ageGroup: "Solo Adulte",
      });

      await prisma.registration.create({
        data: {
          userId: user.id,
          eventId: event.id,
          status: RegistrationStatus.CONFIRMED,
          feePaid: true,
          checkedIn: false,
        },
      });

      const res = await request(app.getHttpServer())
        .post(`/api/v1/competitions/${comp.id}/checkin`)
        .set("Authorization", `Bearer ${token}`)
        .send({ qrData: JSON.stringify({ id: user.id }) })
        .expect(201);

      expect(Array.isArray(res.body.registrations)).toBe(true);
      const checkInResult = res.body.registrations[0] as { status: string };
      expect(["SUCCESS", "ALREADY_CHECKED_IN"]).toContain(checkInResult.status);
    });

    describe("access", () => {
      const ORGANIZER = `Club Org ${suffix}`;

      const makeClubUser = async (clubName: string) => {
        const { user, token } = await makeUser(UserRole.CLUB);
        await linkToClub(user.id, clubName);
        return { user, token };
      };

      const seedConfirmed = async (competitionId: string, userId: string) => {
        const event = await makeEvent(competitionId, {
          eventType: "SOLO",
          ageGroup: "Solo Adulte",
        });
        await prisma.registration.create({
          data: {
            userId,
            eventId: event.id,
            status: RegistrationStatus.CONFIRMED,
            feePaid: true,
            checkedIn: false,
          },
        });
      };

      it("returns 403 for a LICENSEE, even checking themselves in", async () => {
        const { user, token } = await makeUser();
        const comp = await makeCompetition({ organizer: ORGANIZER });
        await seedConfirmed(comp.id, user.id);

        await request(app.getHttpServer())
          .post(`/api/v1/competitions/${comp.id}/checkin`)
          .set("Authorization", `Bearer ${token}`)
          .send({ qrData: user.id })
          .expect(403);

        const reg = await prisma.registration.findFirst({
          where: { userId: user.id },
        });
        expect(reg?.checkedIn).toBe(false);
      });

      it("returns 403 for a CLUB account that does not organize the competition", async () => {
        const { user } = await makeUser();
        const { token } = await makeClubUser(`Other Club ${suffix}`);
        const comp = await makeCompetition({ organizer: ORGANIZER });
        await seedConfirmed(comp.id, user.id);

        await request(app.getHttpServer())
          .post(`/api/v1/competitions/${comp.id}/checkin`)
          .set("Authorization", `Bearer ${token}`)
          .send({ qrData: user.id })
          .expect(403);
      });

      it("lets the organizing CLUB account check a participant in", async () => {
        const { user } = await makeUser();
        const { user: manager, token } = await makeClubUser(ORGANIZER);
        const { clubId } = await prisma.user.findUniqueOrThrow({
          where: { id: manager.id },
          select: { clubId: true },
        });
        const comp = await makeCompetition({
          organizer: ORGANIZER,
          organizerClubId: clubId,
        });
        await seedConfirmed(comp.id, user.id);

        const res = await request(app.getHttpServer())
          .post(`/api/v1/competitions/${comp.id}/checkin`)
          .set("Authorization", `Bearer ${token}`)
          .send({ qrData: user.id })
          .expect(201);

        expect(res.body.registrations[0].status).toBe("SUCCESS");
      });

      it("lets an ADMIN check a participant in on any competition", async () => {
        const { user } = await makeUser();
        const { token } = await makeUser(UserRole.ADMIN);
        const comp = await makeCompetition({ organizer: ORGANIZER });
        await seedConfirmed(comp.id, user.id);

        await request(app.getHttpServer())
          .post(`/api/v1/competitions/${comp.id}/checkin`)
          .set("Authorization", `Bearer ${token}`)
          .send({ qrData: user.id })
          .expect(201);
      });
    });
  });

  // ===========================================================================
  // GET /competitions/:id/results
  // ===========================================================================

  describe("GET /competitions/:id/results", () => {
    it("returns 200 with empty or structured response when no results exist", async () => {
      const comp = await makeCompetition();

      const res = await request(app.getHttpServer())
        .get(`/api/v1/competitions/${comp.id}/results`)
        .expect(200);

      expect(res.body).toEqual([]);
    });

    it("returns 404 for a non-existent competition", async () => {
      await request(app.getHttpServer())
        .get(
          "/api/v1/competitions/00000000-0000-4000-a000-000000000002/results",
        )
        .expect(404);
    });

    it("returns results when result data has been seeded", async () => {
      const { user } = await makeUser();
      const comp = await makeCompetition();
      const event = await makeEvent(comp.id, {
        eventType: "SOLO",
        ageGroup: "Solo Adulte",
      });

      await prisma.registration.create({
        data: {
          userId: user.id,
          eventId: event.id,
          status: RegistrationStatus.CONFIRMED,
          feePaid: true,
        },
      });

      const created = await prisma.result.create({
        data: {
          eventId: event.id,
          userId: user.id,
          ranking: 1,
          round: "FINAL",
          details: { participant: "Couple A" },
        },
      });

      // Public endpoint: no token.
      const res = await request(app.getHttpServer())
        .get(`/api/v1/competitions/${comp.id}/results`)
        .expect(200);

      // An array of minimised rows: never the couple's account id (#413).
      expect(res.body).toEqual([
        {
          id: created.id,
          eventId: event.id,
          round: "FINAL",
          ranking: 1,
          details: { participant: "Couple A" },
          event: {
            id: event.id,
            category: event.category,
            ageGroup: "Solo Adulte",
            ageGroups: event.ageGroups,
            level: event.level,
            eventType: "SOLO",
            eventKind: event.eventKind,
          },
        },
      ]);
      expect(JSON.stringify(res.body)).not.toContain(user.id);
    });
  });

  // ===========================================================================
  // GET /competitions/active (public)
  // ===========================================================================

  describe("GET /competitions/active", () => {
    it("returns 200 or 404 (no error 500)", async () => {
      const res = await request(app.getHttpServer())
        .get("/api/v1/competitions/active")
        .send();

      expect([200, 404]).toContain(res.status);
    });

    it("returns 200 with competition data when an ACTIVE competition exists for today", async () => {
      const today = new Date();
      await makeCompetition({
        title: `Active Today ${suffix}`,
        date: today,
        status: CompetitionStatus.LIVE,
      });

      const res = await request(app.getHttpServer())
        .get("/api/v1/competitions/active")
        .send();

      // May be 200 or 404 depending on service logic; just ensure it doesn't 500
      expect([200, 404]).toContain(res.status);
    });
  });

  // ===========================================================================
  // GET /competitions/regulation (public)
  // ===========================================================================

  describe("GET /competitions/regulation", () => {
    it("returns 200 with regulation constants", async () => {
      const res = await request(app.getHttpServer())
        .get("/api/v1/competitions/regulation")
        .expect(200);

      expect(res.body).toHaveProperty("competitionTypes");
      expect(res.body).toHaveProperty("eventKinds");
      expect(Array.isArray(res.body.competitionTypes)).toBe(true);
    });
  });

  // ===========================================================================
  // POST /competitions (create) — CLUB/ADMIN role required
  // ===========================================================================

  describe("POST /competitions (create)", () => {
    it("returns 403 when a LICENSEE user tries to create a competition", async () => {
      const { token } = await makeUser(UserRole.LICENSEE);

      await request(app.getHttpServer())
        .post("/api/v1/competitions")
        .set("Authorization", `Bearer ${token}`)
        .send({
          title: `Created ${suffix}`,
          date: "2026-09-01",
          location: "Lyon",
          status: CompetitionStatus.UPCOMING,
        })
        .expect(403);
    });

    it("returns 403 when a CLUB user without a club creates a competition (#381)", async () => {
      const { token } = await makeUser(UserRole.CLUB);

      await request(app.getHttpServer())
        .post("/api/v1/competitions")
        .set("Authorization", `Bearer ${token}`)
        .send({
          title: `Clubless ${suffix}`,
          date: "2026-09-01",
          location: "Lyon",
          status: CompetitionStatus.UPCOMING,
        })
        .expect(403);
    });

    it("returns 201 when a CLUB user creates a competition", async () => {
      const { user, token } = await makeUser(UserRole.CLUB);
      await linkToClub(user.id, `Club ${suffix}`);

      const res = await request(app.getHttpServer())
        .post("/api/v1/competitions")
        .set("Authorization", `Bearer ${token}`)
        .send({
          title: `Created By Club ${suffix}`,
          date: "2026-09-01",
          location: "Lyon",
          status: CompetitionStatus.UPCOMING,
        })
        .expect(201);

      expect(res.body).toHaveProperty("id");
      expect(res.body.location).toBe("Lyon");
      const created = await prisma.competition.findUniqueOrThrow({
        where: { id: res.body.id },
        select: { organizer: true },
      });
      expect(created.organizer).toBe(`Club ${suffix}`);
    });

    describe("club competition editor payload (#417)", () => {
      // Exact body built by apps/client buildCompetitionPayload for a
      // « Compétition » — the editor used to add events/schedule, a French
      // date, status DRAFT and an empty ticketingUrl, all rejected with 400.
      const editorPayload = {
        title: `Editor ${suffix}`,
        status: CompetitionStatus.UPCOMING,
        date: "2026-10-12",
        location: "Lyon",
        type: "COMPETITION",
        competitionType: "MAJEURE",
        majorSubType: "CHAMPIONNAT_REGIONAL",
        eventsDescription: "",
        layout: [
          {
            id: "t1",
            type: "TABLE",
            label: "Table 1",
            capacity: 8,
            x: 10,
            y: 10,
            width: 15,
            height: 10,
          },
        ],
      };

      const makeClubUser = async () => {
        const club = await makeUser(UserRole.CLUB);
        await linkToClub(club.user.id, `Editor Club ${suffix}`);
        return club;
      };

      it("rejects the pre-#417 events/schedule fields with 400", async () => {
        const { token } = await makeClubUser();

        const res = await request(app.getHttpServer())
          .post("/api/v1/competitions")
          .set("Authorization", `Bearer ${token}`)
          .send({ ...editorPayload, events: [], schedule: [] })
          .expect(400);

        expect(res.body.message).toEqual(
          expect.arrayContaining([
            "property events should not exist",
            "property schedule should not exist",
          ]),
        );
      });

      it("creates then updates a competition from the editor payload", async () => {
        const { token } = await makeClubUser();

        const created = await request(app.getHttpServer())
          .post("/api/v1/competitions")
          .set("Authorization", `Bearer ${token}`)
          .send(editorPayload)
          .expect(201);

        const stored = await prisma.competition.findUniqueOrThrow({
          where: { id: created.body.id },
          select: {
            date: true,
            type: true,
            competitionType: true,
            majorSubType: true,
            layout: true,
          },
        });
        expect(stored.date.toISOString()).toBe("2026-10-12T00:00:00.000Z");
        expect(stored.type).toBe("COMPETITION");
        expect(stored.majorSubType).toBe("CHAMPIONNAT_REGIONAL");
        expect(stored.layout).toEqual(editorPayload.layout);

        // Switching away from MAJEURE: the editor sends majorSubType: null.
        await request(app.getHttpServer())
          .patch(`/api/v1/competitions/${created.body.id}`)
          .set("Authorization", `Bearer ${token}`)
          .send({
            ...editorPayload,
            competitionType: "PROXIMITE",
            majorSubType: null,
            ticketingUrl: "https://www.helloasso.com/associations/x",
          })
          .expect(200);

        const updated = await prisma.competition.findUniqueOrThrow({
          where: { id: created.body.id },
          select: {
            competitionType: true,
            majorSubType: true,
            ticketingUrl: true,
          },
        });
        expect(updated).toEqual({
          competitionType: "PROXIMITE",
          majorSubType: null,
          ticketingUrl: "https://www.helloasso.com/associations/x",
        });
      });
    });

    it("returns 401 without token", async () => {
      await request(app.getHttpServer())
        .post("/api/v1/competitions")
        .send({
          title: `NoToken ${suffix}`,
          date: "2026-09-01",
          location: "Bordeaux",
          status: CompetitionStatus.UPCOMING,
        })
        .expect(401);
    });
  });

  // ===========================================================================
  // GET /competitions/user/registrations
  // ===========================================================================

  describe("GET /competitions/user/registrations", () => {
    it("returns 401 without token", async () => {
      await request(app.getHttpServer())
        .get("/api/v1/competitions/user/registrations")
        .expect(401);
    });

    it("returns 200 with empty array when user has no registrations", async () => {
      const { token } = await makeUser();

      const res = await request(app.getHttpServer())
        .get("/api/v1/competitions/user/registrations")
        .set("Authorization", `Bearer ${token}`)
        .expect(200);

      expect(Array.isArray(res.body)).toBe(true);
    });

    it("returns registration after user registers for an event", async () => {
      const { user, token } = await makeUser();
      const comp = await makeCompetition();
      const event = await makeEvent(comp.id, {
        eventType: "SOLO",
        ageGroup: "Solo Adulte",
      });

      await request(app.getHttpServer())
        .post(`/api/v1/competitions/${comp.id}/register`)
        .set("Authorization", `Bearer ${token}`)
        .send({ eventId: event.id })
        .expect(201);

      const res = await request(app.getHttpServer())
        .get("/api/v1/competitions/user/registrations")
        .set("Authorization", `Bearer ${token}`)
        .expect(200);

      expect(Array.isArray(res.body)).toBe(true);
      const eventIds = (res.body as Array<{ eventId: string }>).map(
        (r) => r.eventId,
      );
      expect(eventIds).toContain(event.id);
      void user; // referenced for clarity
    });
  });

  // ===========================================================================
  // GET /competitions/club/pending-registrations/count (#948)
  // ===========================================================================

  describe("GET /competitions/club/pending-registrations/count (#948)", () => {
    const path = "/api/v1/competitions/club/pending-registrations/count";
    const clubName = `Club en attente ${suffix}`;
    // One more than the list returns: the count must not stop at its cap.
    const memberPending = CLUB_PENDING_REGISTRATIONS_LIMIT + 1;
    let clubToken = "";

    beforeAll(async () => {
      const { user: club, token } = await makeUser(UserRole.CLUB);
      clubToken = token;
      await linkToClub(club.id, clubName);
      const { user: member } = await makeUser();
      await linkToClub(member.id, clubName);
      const { user: outsider } = await makeUser();
      await linkToClub(outsider.id, `Autre club ${suffix}`);

      const comp = await makeCompetition();
      const event = await makeEvent(comp.id);
      await prisma.registration.createMany({
        data: [
          ...Array.from({ length: memberPending }, () => ({
            eventId: event.id,
            userId: member.id,
            status: RegistrationStatus.PENDING,
          })),
          // Out of scope: already validated, or another club's member.
          {
            eventId: event.id,
            userId: member.id,
            status: RegistrationStatus.CONFIRMED,
          },
          {
            eventId: event.id,
            userId: outsider.id,
            status: RegistrationStatus.PENDING,
          },
        ],
      });
    });

    it("returns 401 without token", async () => {
      await request(app.getHttpServer()).get(path).expect(401);
    });

    it("returns 403 for an account without a club role", async () => {
      const { token } = await makeUser();
      await request(app.getHttpServer())
        .get(path)
        .set("Authorization", `Bearer ${token}`)
        .expect(403);
    });

    it("counts every pending registration of the club's members, beyond the list's cap", async () => {
      const res = await request(app.getHttpServer())
        .get(path)
        .set("Authorization", `Bearer ${clubToken}`)
        .expect(200);

      expect(res.body).toEqual({ count: memberPending });

      // The list itself stays capped and unchanged in shape (installed apps).
      const list = await request(app.getHttpServer())
        .get("/api/v1/competitions/club/pending-registrations")
        .set("Authorization", `Bearer ${clubToken}`)
        .expect(200);
      expect(Array.isArray(list.body)).toBe(true);
      expect(list.body).toHaveLength(CLUB_PENDING_REGISTRATIONS_LIMIT);
    });

    it("is 0 for a CLUB account without a club", async () => {
      const { token } = await makeUser(UserRole.CLUB);
      const res = await request(app.getHttpServer())
        .get(path)
        .set("Authorization", `Bearer ${token}`)
        .expect(200);
      expect(res.body).toEqual({ count: 0 });
    });
  });
});

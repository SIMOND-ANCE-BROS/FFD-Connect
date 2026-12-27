import { ExecutionContext, INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { UserRole } from "@prisma/client";
import request from "supertest";
import { AdminClubsQueryService } from "../src/admin/admin-clubs.query-service";
import { AppModule } from "../src/app.module";
import { JwtAuthGuard } from "../src/auth/jwt-auth.guard";
import { PrismaService } from "../src/prisma/prisma.service";
import { RedisService } from "../src/redis/redis.service";
import { NOT_AMBIANCE_TRACK_WHERE } from "../src/tracks/track-visibility.util";
import { createMockPrismaService } from "./mocks/prisma.mock";
import { applyE2EOverrides, configureTestApp } from "./test-app.factory";

/** Every admin route; extended by later tasks. */
const ADMIN_ROUTES: Array<
  [method: "get" | "patch" | "post" | "put" | "delete", path: string]
> = [
  ["get", "/api/v1/admin/reference-data"],
  ["get", "/api/v1/admin/clubs"],
  ["post", "/api/v1/admin/clubs"],
  ["get", "/api/v1/admin/clubs/options"],
  ["get", "/api/v1/admin/clubs/00000000-0000-4000-8000-000000000000"],
  ["patch", "/api/v1/admin/clubs/00000000-0000-4000-8000-000000000000"],
  ["post", "/api/v1/admin/clubs/00000000-0000-4000-8000-000000000000/status"],
  ["delete", "/api/v1/admin/clubs/00000000-0000-4000-8000-000000000000"],
  ["get", "/api/v1/admin/audit-log"],
  ["get", "/api/v1/admin/search?q=ab"],
  ["get", "/api/v1/admin/users"],
  ["get", "/api/v1/admin/users/00000000-0000-4000-8000-000000000000"],
  ["patch", "/api/v1/admin/users/00000000-0000-4000-8000-000000000000"],
  ["post", "/api/v1/admin/users/00000000-0000-4000-8000-000000000000/status"],
  ["delete", "/api/v1/admin/users/00000000-0000-4000-8000-000000000000"],
  ["post", "/api/v1/admin/users"],
  [
    "post",
    "/api/v1/admin/users/00000000-0000-4000-8000-000000000000/resend-invitation",
  ],
  // Moderation queue: ADMIN-only per method on the shared track-corrections controller.
  ["get", "/api/v1/track-corrections?status=PENDING&reason=MPM&q=paso"],
  ["get", "/api/v1/track-corrections/00000000-0000-4000-8000-000000000000"],
  // Track catalogue (lot 3): ADMIN-only at class level.
  ["get", "/api/v1/admin/tracks"],
  ["get", "/api/v1/admin/tracks/00000000-0000-4000-8000-000000000000"],
  ["post", "/api/v1/admin/tracks/check"],
  ["post", "/api/v1/admin/tracks"],
  // Database stats (lot 4): ADMIN-only at class level.
  ["get", "/api/v1/admin/stats"],
  ["get", "/api/v1/admin/stats?period=6m"],
  // App usage (lot 5): ADMIN-only at class level.
  ["get", "/api/v1/admin/usage"],
  ["get", "/api/v1/admin/usage?period=7d&space=CLUB"],
  ["get", "/api/v1/admin/usage?period=90d"],
  // Licence renewal moderation (#266): ADMIN-only at class level.
  ["get", "/api/v1/admin/license-renewals"],
  ["get", "/api/v1/admin/license-renewals?status=REJECTED&take=50"],
  [
    "get",
    "/api/v1/admin/license-renewals/00000000-0000-4000-8000-000000000000",
  ],
  [
    "get",
    "/api/v1/admin/license-renewals/00000000-0000-4000-8000-000000000000/documents/00000000-0000-4000-8000-000000000001/file",
  ],
  [
    "post",
    "/api/v1/admin/license-renewals/00000000-0000-4000-8000-000000000000/approve",
  ],
  [
    "post",
    "/api/v1/admin/license-renewals/00000000-0000-4000-8000-000000000000/reject",
  ],
  ["get", "/api/v1/admin/committees"],
  ["post", "/api/v1/admin/committees"],
  ["get", "/api/v1/admin/committees/clubs"],
  ["patch", "/api/v1/admin/committees/00000000-0000-4000-8000-000000000000"],
  ["delete", "/api/v1/admin/committees/00000000-0000-4000-8000-000000000000"],
  [
    "put",
    "/api/v1/admin/committees/00000000-0000-4000-8000-000000000000/clubs",
  ],
  [
    "get",
    "/api/v1/admin/committees/competitions/00000000-0000-4000-8000-000000000000",
  ],
  [
    "put",
    "/api/v1/admin/committees/competitions/00000000-0000-4000-8000-000000000000",
  ],
  ["get", "/api/v1/admin/disciplines"],
  ["post", "/api/v1/admin/disciplines"],
  ["patch", "/api/v1/admin/disciplines/00000000-0000-4000-8000-000000000000"],
  ["delete", "/api/v1/admin/disciplines/00000000-0000-4000-8000-000000000000"],
  ["post", "/api/v1/admin/dance-domains"],
  ["patch", "/api/v1/admin/dance-domains/00000000-0000-4000-8000-000000000000"],
  [
    "delete",
    "/api/v1/admin/dance-domains/00000000-0000-4000-8000-000000000000",
  ],
];

describe("Admin routes (e2e) — role matrix", () => {
  let app: INestApplication;
  let currentRole: UserRole | null = UserRole.ADMIN;
  let prisma: ReturnType<typeof createMockPrismaService>;

  beforeAll(async () => {
    prisma = createMockPrismaService();
    const moduleRef = await applyE2EOverrides(
      Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(PrismaService)
        .useValue(prisma)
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
        })
        .overrideGuard(JwtAuthGuard)
        .useValue({
          canActivate: (ctx: ExecutionContext) => {
            if (currentRole === null) return false;
            const req = ctx
              .switchToHttp()
              .getRequest<{ user?: { userId: string; role: UserRole } }>();
            req.user = { userId: "caller-id", role: currentRole };
            return true;
          },
        }),
    ).compile();
    app = moduleRef.createNestApplication();
    await configureTestApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  const server = () => app.getHttpServer() as Parameters<typeof request>[0];

  describe.each([UserRole.LICENSEE, UserRole.CLUB, UserRole.STAFF])(
    "as %s",
    (role) => {
      it.each(ADMIN_ROUTES)("%s %s → 403", async (method, path) => {
        currentRole = role;
        await request(server())[method](path).send({}).expect(403);
      });
    },
  );

  it.each(ADMIN_ROUTES)(
    "unauthenticated %s %s → 401/403",
    async (method, path) => {
      currentRole = null;
      const res = await request(server())[method](path).send({});
      expect([401, 403]).toContain(res.status);
    },
  );

  it("admin can read reference data", async () => {
    currentRole = UserRole.ADMIN;
    const res = await request(server())
      .get("/api/v1/admin/reference-data")
      .expect(200);
    expect(res.body.roles).toEqual(["LICENSEE", "CLUB", "STAFF", "ADMIN"]);
  });

  it("admin creates a club (201) and a duplicate name is a 409", async () => {
    currentRole = UserRole.ADMIN;
    const detail = {
      id: "c-new",
      name: "Club Neuf",
      registrationMode: "MEMBERS_AUTO_CONFIRM",
      disabledAt: null,
      createdAt: new Date(),
      competitionCount: 0,
      partnershipCount: 0,
      soloTeamCount: 0,
      members: [],
    };
    prisma.$transaction.mockImplementation(((fn: (tx: unknown) => unknown) =>
      fn(prisma)) as never);
    prisma.club.findFirst.mockResolvedValueOnce(null);
    prisma.club.create.mockResolvedValue({ id: "c-new" } as never);
    // The new club, read back to link the accounts already carrying its name.
    prisma.club.findMany.mockResolvedValueOnce([{ id: "c-new" }] as never);
    prisma.adminAuditLog.create.mockResolvedValue({} as never);
    const detailSpy = jest
      .spyOn(AdminClubsQueryService.prototype, "detail")
      .mockResolvedValue(detail as never);
    const res = await request(server())
      .post("/api/v1/admin/clubs")
      .send({ name: "Club Neuf" });
    expect(res.status).toBe(201);
    expect(res.body.id).toBe("c-new");

    prisma.club.findFirst.mockResolvedValueOnce({
      id: "c-new",
      name: "Club Neuf",
    } as never);
    await request(server())
      .post("/api/v1/admin/clubs")
      .send({ name: "club neuf" })
      .expect(409);
    detailSpy.mockRestore();
  });

  it("rejects an invalid club body with 400", async () => {
    currentRole = UserRole.ADMIN;
    await request(server())
      .post("/api/v1/admin/clubs")
      .send({ name: "   " })
      .expect(400);
  });

  it("searches from two characters on, and never queries below (#1423)", async () => {
    currentRole = UserRole.ADMIN;
    for (const query of ["", "?q=", "?q=%20a%20", `?q=${"a".repeat(101)}`]) {
      await request(server()).get(`/api/v1/admin/search${query}`).expect(400);
    }
    expect(prisma.competition.findMany).not.toHaveBeenCalled();

    prisma.user.findMany.mockResolvedValueOnce([]);
    prisma.club.findMany.mockResolvedValueOnce([]);
    prisma.competition.findMany.mockResolvedValueOnce([]);
    const res = await request(server())
      .get("/api/v1/admin/search?q=ab")
      .expect(200);
    expect(res.body).toEqual({ users: [], clubs: [], competitions: [] });
  });

  it("the former club-accounts route is gone", async () => {
    currentRole = UserRole.ADMIN;
    await request(server())
      .post("/api/v1/admin/club-accounts")
      .send({})
      .expect(404);
  });

  it("serves /pending-count and /mine before /:id", async () => {
    currentRole = UserRole.ADMIN;
    prisma.trackCorrection.count.mockResolvedValue(4);
    prisma.trackCorrection.findMany.mockResolvedValue([]);
    const count = await request(server()).get(
      "/api/v1/track-corrections/pending-count",
    );
    expect(count.status).toBe(200);
    expect(count.body).toEqual({ count: 4 });

    currentRole = UserRole.LICENSEE;
    await request(server()).get("/api/v1/track-corrections/mine").expect(200);
  });

  it("parses repeated and comma-separated reasons and trims the search", async () => {
    currentRole = UserRole.ADMIN;
    prisma.trackCorrection.count.mockResolvedValue(0);
    prisma.trackCorrection.findMany.mockResolvedValue([]);
    await request(server())
      .get(
        "/api/v1/track-corrections?status=PENDING&reason=MPM&reason=TITLE,DANCE&q=%20paso%20",
      )
      .expect(200);
    expect(prisma.trackCorrection.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          status: "PENDING",
          reason: { in: ["MPM", "TITLE", "DANCE"] },
          track: {
            OR: [
              { titleSearch: { contains: "paso", mode: "insensitive" } },
              { artistSearch: { contains: "paso", mode: "insensitive" } },
            ],
          },
        },
      }),
    );
  });

  it.each(["reason=NOPE", "q=p", "q=%20%20p%20"])(
    "refuses the moderation filter %s (400)",
    async (qs) => {
      currentRole = UserRole.ADMIN;
      await request(server())
        .get(`/api/v1/track-corrections?${qs}`)
        .expect(400);
    },
  );

  it("GET /track-corrections/:id answers 404 for an unknown proposal", async () => {
    currentRole = UserRole.ADMIN;
    prisma.trackCorrection.findUnique.mockResolvedValue(null);
    await request(server())
      .get("/api/v1/track-corrections/00000000-0000-4000-8000-000000000000")
      .expect(404);
  });

  it("admin can filter the audit log on moderation decisions", async () => {
    currentRole = UserRole.ADMIN;
    prisma.adminAuditLog.count.mockResolvedValue(0);
    prisma.adminAuditLog.findMany.mockResolvedValue([]);
    await request(server())
      .get("/api/v1/admin/audit-log?targetType=TRACK_CORRECTION")
      .expect(200);
    expect(prisma.adminAuditLog.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { targetType: "TRACK_CORRECTION" } }),
    );
  });

  it('parses the catalogue flags as booleans, "false" included', async () => {
    currentRole = UserRole.ADMIN;
    prisma.track.count.mockResolvedValue(0);
    prisma.track.findMany.mockResolvedValue([]);
    await request(server())
      .get(
        "/api/v1/admin/tracks?blacklisted=false&ambiance=false&status=ERROR&q=%20paso%20&style=Rumba&take=50",
      )
      .expect(200);
    expect(prisma.track.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          AND: [
            {
              OR: [
                { titleSearch: { contains: "paso", mode: "insensitive" } },
                { artistSearch: { contains: "paso", mode: "insensitive" } },
              ],
            },
            { status: "ERROR" },
            { blacklisted: false },
            { style: { equals: "Rumba", mode: "insensitive" } },
            NOT_AMBIANCE_TRACK_WHERE,
          ],
        },
        take: 50,
      }),
    );
  });

  it.each(["blacklisted=yes", "ambiance=1", "status=DONE", "q=p", "take=101"])(
    "refuses the catalogue filter %s (400)",
    async (qs) => {
      currentRole = UserRole.ADMIN;
      await request(server()).get(`/api/v1/admin/tracks?${qs}`).expect(400);
    },
  );

  it("GET /admin/tracks/:id answers 404 for an unknown track and 400 for a non-UUID", async () => {
    currentRole = UserRole.ADMIN;
    prisma.track.findUnique.mockResolvedValue(null);
    await request(server())
      .get("/api/v1/admin/tracks/00000000-0000-4000-8000-000000000000")
      .expect(404);
    await request(server()).get("/api/v1/admin/tracks/not-a-uuid").expect(400);
  });

  it("filters the moderation queue on one track", async () => {
    currentRole = UserRole.ADMIN;
    prisma.trackCorrection.count.mockResolvedValue(0);
    prisma.trackCorrection.findMany.mockResolvedValue([]);
    await request(server())
      .get(
        "/api/v1/track-corrections?trackId=00000000-0000-4000-8000-000000000000",
      )
      .expect(200);
    expect(prisma.trackCorrection.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { trackId: "00000000-0000-4000-8000-000000000000" },
      }),
    );
  });

  const postImport = () =>
    request(server())
      .post("/api/v1/admin/tracks")
      .field("title", "T")
      .field("artist", "A")
      .field("sha256", "a".repeat(64));

  it("refuses an audio file over 20 MB (413) at the multer limit of the route, and stores nothing", async () => {
    currentRole = UserRole.ADMIN;
    prisma.track.create.mockClear();
    const res = await postImport().attach(
      "audio",
      Buffer.alloc(20 * 1024 * 1024 + 1, 0xff),
      "big.mp3",
    );
    expect(res.status).toBe(413);
    // multer's own message: the route limit fired while reading, not the service after buffering.
    expect(res.body.message).toBe("File too large");
    expect(prisma.track.create).not.toHaveBeenCalled();
  });

  it("refuses a file that is not an MP3, whatever its name and declared type (400)", async () => {
    currentRole = UserRole.ADMIN;
    const res = await postImport().attach(
      "audio",
      Buffer.from("RIFF\u0000\u0000\u0000\u0000WAVEfmt "),
      {
        filename: "song.mp3",
        contentType: "audio/mpeg",
      },
    );
    expect(res.status).toBe(400);
    expect(res.body.message).toBe("Le fichier audio n'est pas un MP3.");
  });

  it("refuses an unexpected file part (400)", async () => {
    currentRole = UserRole.ADMIN;
    const res = await postImport().attach("image", Buffer.from("ID3"), "x.mp3");
    expect(res.status).toBe(400);
  });

  it("refuses a duplicate check of more than 200 items (400)", async () => {
    currentRole = UserRole.ADMIN;
    await request(server())
      .post("/api/v1/admin/tracks/check")
      .send({
        items: Array.from({ length: 201 }, () => ({ sha256: "a".repeat(64) })),
      })
      .expect(400);
  });

  it("rejects an unknown stats period with 400", async () => {
    currentRole = UserRole.ADMIN;
    await request(server()).get("/api/v1/admin/stats?period=1y").expect(400);
  });

  it("serves stats with the 12w default", async () => {
    currentRole = UserRole.ADMIN;
    // mockDeep returns undefined: lists must be lists for the real service.
    prisma.$queryRaw.mockResolvedValue([] as never);
    (prisma.user.groupBy as unknown as jest.Mock).mockResolvedValue([]);
    (prisma.competition.groupBy as unknown as jest.Mock).mockResolvedValue([]);
    (prisma.track.groupBy as unknown as jest.Mock).mockResolvedValue([]);
    const res = await request(server()).get("/api/v1/admin/stats").expect(200);
    expect(res.body.period).toBe("12w");
    expect(res.body.buckets).toHaveLength(12);
    expect(res.body.users.signups).toHaveLength(12);
  });

  it("rejects an unknown usage period with 400", async () => {
    currentRole = UserRole.ADMIN;
    await request(server()).get("/api/v1/admin/usage?period=1y").expect(400);
  });

  it("serves 90-day usage to an ADMIN: aggregates only, no install ID", async () => {
    currentRole = UserRole.ADMIN;
    prisma.$queryRaw.mockResolvedValue([] as never);
    const res = await request(server())
      .get("/api/v1/admin/usage?period=90d")
      .expect(200);
    expect(res.body.period).toBe("90d");
    expect(res.body.events).toHaveLength(90);
    expect(res.body).toMatchObject({
      activeInstallsToday: 0,
      activeInstallsLast7Days: 0,
      activeInstallsThisMonth: 0,
      activeInstallsPerDayByPlatform: { ios: 0, android: 0 },
    });
    expect(JSON.stringify(res.body)).not.toContain("installId");
  });

  describe("column filters with operators (#557)", () => {
    const filters = (list: unknown) =>
      `filters=${encodeURIComponent(JSON.stringify(list))}`;

    it("translates the filters of the user list into the Prisma where", async () => {
      currentRole = UserRole.ADMIN;
      prisma.user.count.mockResolvedValue(0);
      prisma.user.findMany.mockResolvedValue([]);
      await request(server())
        .get(
          `/api/v1/admin/users?${filters([
            { field: "name", op: "contains", value: "mar" },
            { field: "lastLoginAt", op: "isEmpty" },
          ])}`,
        )
        .expect(200);
      const call = prisma.user.findMany.mock.calls.at(-1)?.[0] as {
        where: unknown;
        take: number;
      };
      // Always a bounded page.
      expect(call.take).toBeLessThanOrEqual(100);
      expect(call.where).toEqual({
        AND: [
          {
            OR: [
              { lastNameSearch: { contains: "mar", mode: "insensitive" } },
              { firstNameSearch: { contains: "mar", mode: "insensitive" } },
            ],
          },
          { lastLoginAt: null },
        ],
      });
    });

    it("ORs the conditions of one column, ANDed with the other columns (#673)", async () => {
      currentRole = UserRole.ADMIN;
      prisma.user.count.mockResolvedValue(0);
      prisma.user.findMany.mockResolvedValue([]);
      await request(server())
        .get(
          `/api/v1/admin/users?${filters([
            { field: "email", op: "contains", value: "gmail", join: "or" },
            { field: "email", op: "contains", value: "hotmail", join: "or" },
            { field: "lastLoginAt", op: "isEmpty" },
          ])}`,
        )
        .expect(200);
      const call = prisma.user.findMany.mock.calls.at(-1)?.[0] as {
        where: unknown;
        take: number;
      };
      expect(call.take).toBeLessThanOrEqual(100);
      expect(call.where).toEqual({
        AND: [
          {
            OR: [
              { email: { contains: "gmail", mode: "insensitive" } },
              { email: { contains: "hotmail", mode: "insensitive" } },
            ],
          },
          { lastLoginAt: null },
        ],
      });
    });

    it.each([
      ["/api/v1/admin/users", "name"],
      ["/api/v1/admin/clubs", "name"],
      ["/api/v1/admin/audit-log", "actor"],
      ["/api/v1/admin/tracks", "title"],
      ["/api/v1/track-corrections", "track"],
      ["/api/v1/admin/license-renewals", "name"],
    ])(
      "%s refuses more than 5 conditions on one column (#673)",
      async (path, field) => {
        currentRole = UserRole.ADMIN;
        const sixOnOneField = Array.from({ length: 6 }, (_, i) => ({
          field,
          op: "contains",
          value: `v${i}`,
          join: "or",
        }));
        const res = await request(server())
          .get(`${path}?${filters(sixOnOneField)}`)
          .expect(400);
        expect(JSON.stringify(res.body)).toContain(
          `5 conditions au plus sur ${field}`,
        );
      },
    );

    it("refuses mixed joins on one column with 400 (#673)", async () => {
      currentRole = UserRole.ADMIN;
      const res = await request(server())
        .get(
          `/api/v1/admin/users?${filters([
            { field: "name", op: "contains", value: "a", join: "or" },
            { field: "name", op: "contains", value: "b", join: "and" },
          ])}`,
        )
        .expect(400);
      expect(JSON.stringify(res.body)).toContain("même join");
    });

    it.each([
      "/api/v1/admin/users",
      "/api/v1/admin/clubs",
      "/api/v1/admin/audit-log",
      "/api/v1/admin/tracks",
      "/api/v1/track-corrections",
      "/api/v1/admin/license-renewals",
    ])("%s refuses a field outside its whitelist with 400", async (path) => {
      currentRole = UserRole.ADMIN;
      const res = await request(server())
        .get(`${path}?${filters([{ field: "password", op: "isEmpty" }])}`)
        .expect(400);
      expect(JSON.stringify(res.body)).toContain("champ non filtrable");
    });

    it.each([
      ["a malformed JSON", "filters=%5Boops"],
      [
        "an operator of another kind",
        filters([{ field: "email", op: "lt", value: "a" }]),
      ],
      [
        "an unknown enum value",
        filters([{ field: "role", op: "in", value: ["ROOT"] }]),
      ],
      [
        "a Prisma operator smuggled as value",
        filters([{ field: "email", op: "contains", value: { not: "" } }]),
      ],
    ])("refuses %s with 400", async (_label, query) => {
      currentRole = UserRole.ADMIN;
      await request(server()).get(`/api/v1/admin/users?${query}`).expect(400);
    });
  });

  describe("licence renewal moderation (#266) — validation", () => {
    const base =
      "/api/v1/admin/license-renewals/00000000-0000-4000-8000-000000000000";

    it("caps the page at 50", async () => {
      currentRole = UserRole.ADMIN;
      await request(server())
        .get("/api/v1/admin/license-renewals?take=51")
        .expect(400);
    });

    it("rejects an unknown status filter", async () => {
      currentRole = UserRole.ADMIN;
      await request(server())
        .get("/api/v1/admin/license-renewals?status=LOST")
        .expect(400);
    });

    it.each([
      [{}],
      [{ reason: "BECAUSE" }],
      [{ reason: "OTHER", comment: "x".repeat(501) }],
    ])("rejects an invalid refusal %j with 400", async (body) => {
      currentRole = UserRole.ADMIN;
      await request(server()).post(`${base}/reject`).send(body).expect(400);
    });

    it("rejects a malformed licence number with 400", async () => {
      currentRole = UserRole.ADMIN;
      await request(server())
        .post(`${base}/approve`)
        .send({ licenseNumber: "<script>" })
        .expect(400);
    });

    it("the legacy approval route is gone", async () => {
      currentRole = UserRole.ADMIN;
      await request(server())
        .post(
          "/api/v1/licenses/renewal/00000000-0000-4000-8000-000000000000/approve",
        )
        .expect(404);
    });
  });
});

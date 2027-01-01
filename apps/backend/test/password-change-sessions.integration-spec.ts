import { INestApplication } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import { ThrottlerStorage } from "@nestjs/throttler";
import * as bcrypt from "bcrypt";
import request from "supertest";
import { AppModule } from "./../src/app.module";
import { PrismaService } from "./../src/prisma/prisma.service";
import { hashToken } from "./../src/utils/token-hash.util";
import { configureTestApp } from "./test-app.factory";

interface Session {
  access_token: string;
  refresh_token: string;
}

/** Changing the password ends the other sessions, on a real database (#1573). */
describe("Password change and open sessions (integration with real DB)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = `@pwd-change-${Date.now()}.test`;
  const password = "Password123!";
  const newPassword = "Another456!";

  const post = (path: string, body: object, token?: string) => {
    const req = request(app.getHttpServer()).post(`/api/v1/auth/${path}`);
    return (token ? req.set("Authorization", `Bearer ${token}`) : req).send(
      body,
    );
  };
  const createUser = async () =>
    prisma.user.create({
      data: {
        email: `u${Math.random().toString(36).slice(2)}${suffix}`,
        password: await bcrypt.hash(password, 12),
        firstName: "Test",
        lastName: "User",
      },
    });
  const login = async (username: string, secret = password) =>
    (await post("login", { username, password: secret })).body as Session;
  const refreshStatus = async ({ refresh_token }: Session) =>
    (await post("refresh", { refresh_token })).status;
  const change = (session: Session, body: object = {}) =>
    post(
      "change-password",
      { currentPassword: password, newPassword, ...body },
      session.access_token,
    );

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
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
    prisma = moduleFixture.get(PrismaService);
  }, 30000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { contains: suffix } } });
    await app.close();
  });

  it("keeps the session that changes it and ends the others", async () => {
    const { email } = await createUser();
    const mine = await login(email);
    const other = await login(email);

    const res = await change(mine, { refresh_token: mine.refresh_token });
    expect(res.body).toEqual({ success: true });

    expect(await refreshStatus(other)).toBe(401);
    expect(await refreshStatus(mine)).toBe(201);
    expect((await login(email, newPassword)).access_token).toBeTruthy();
  });

  it("keeps it even when a refresh rotated its token meanwhile", async () => {
    const { email } = await createUser();
    const mine = await login(email);
    const other = await login(email);
    const rotated = (
      await post("refresh", { refresh_token: mine.refresh_token })
    ).body as Session;

    await change(rotated, { refresh_token: mine.refresh_token });

    expect(await refreshStatus(rotated)).toBe(201);
    expect(await refreshStatus(other)).toBe(401);
  });

  it("handles sessions opened before token families existed", async () => {
    const { email } = await createUser();
    const mine = await login(email);
    const other = await login(email);
    await prisma.refreshToken.updateMany({
      where: {
        token: { in: [mine, other].map((s) => hashToken(s.refresh_token)) },
      },
      data: { familyId: null },
    });

    await change(mine, { refresh_token: mine.refresh_token });

    expect(await refreshStatus(mine)).toBe(201);
    expect(await refreshStatus(other)).toBe(401);
  });

  it("ends them all when the app does not name its own (older app)", async () => {
    const { email } = await createUser();
    const mine = await login(email);

    expect((await change(mine)).body).toEqual({ success: true });

    expect(await refreshStatus(mine)).toBe(401);
  });

  it("keeps nothing for another account's token", async () => {
    const mine = await login((await createUser()).email);
    const stranger = await login((await createUser()).email);

    await change(mine, { refresh_token: stranger.refresh_token });

    expect(await refreshStatus(mine)).toBe(401);
    expect(await refreshStatus(stranger)).toBe(201);
  });

  it("changes and ends nothing when the current password is wrong", async () => {
    const { email } = await createUser();
    const mine = await login(email);
    const other = await login(email);

    const res = await change(mine, { currentPassword: "Wrong123!" });

    expect(res.status).toBe(403);
    expect(await refreshStatus(other)).toBe(201);
  });
});

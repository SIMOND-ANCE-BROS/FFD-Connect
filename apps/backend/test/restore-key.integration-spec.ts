import { INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Test, TestingModule } from "@nestjs/testing";
import { ThrottlerStorage } from "@nestjs/throttler";
import * as bcrypt from "bcrypt";
import request from "supertest";
import { AppModule } from "./../src/app.module";
import { AuthTokenService } from "./../src/auth/auth-token.service";
import { FakeAndroidPhone } from "./../src/auth/restore-key/fake-android-phone.mock";
import { RESTORE_KEY_ENV } from "./../src/auth/restore-key/restore-key.config";
import { RestoreKeyService } from "./../src/auth/restore-key/restore-key.service";
import { SessionCleanupService } from "./../src/auth/session-cleanup.service";
import { PrismaService } from "./../src/prisma/prisma.service";
import { configureTestApp } from "./test-app.factory";

/** Moving to a new Android phone, end to end on a real database (#1557). */
describe("Android restore keys (integration with real DB)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let tokens: AuthTokenService;
  const suffix = `@restore-${Date.now()}.test`;
  const password = "Password123!";

  const post = (path: string, body: object = {}, token?: string) => {
    const req = request(app.getHttpServer()).post(`/api/v1/auth/${path}`);
    return (token ? req.set("Authorization", `Bearer ${token}`) : req).send(
      body,
    );
  };

  /** Signs in on a phone that then registers its restore key. */
  const signedInPhone = async () => {
    const email = `u${Math.random().toString(36).slice(2)}${suffix}`;
    const user = await prisma.user.create({
      data: {
        email,
        password: await bcrypt.hash(password, 12),
        firstName: "Test",
        lastName: "User",
      },
    });
    const login = await post("login", { username: email, password });
    const { access_token, refresh_token } = login.body as {
      access_token: string;
      refresh_token: string;
    };
    const phone = new FakeAndroidPhone();
    const options = await post("restore-key/options", {}, access_token).expect(
      200,
    );
    await post(
      "restore-key",
      { refresh_token, response: phone.create(options.body.options) },
      access_token,
    ).expect(201);
    return { user, phone, access_token, refresh_token };
  };

  const answerOf = async (phone: FakeAndroidPhone) => {
    const { body } = await post("restore-key/session/options").expect(200);
    return phone.sign(body.options);
  };
  const restore = async (phone: FakeAndroidPhone) =>
    post("restore-key/session", { response: await answerOf(phone) });

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      // The environment is read once, when AppModule is imported.
      .overrideProvider(RestoreKeyService)
      .useFactory({
        factory: (
          config: ConfigService,
          db: PrismaService,
          authTokens: AuthTokenService,
        ) =>
          new RestoreKeyService(
            {
              get: (key: string) =>
                key === RESTORE_KEY_ENV.androidCerts
                  ? FakeAndroidPhone.CERT
                  : config.get<string>(key),
              getOrThrow: (key: string) => config.getOrThrow<string>(key),
            } as unknown as ConfigService,
            db,
            authTokens,
          ),
        inject: [ConfigService, PrismaService, AuthTokenService],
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
    tokens = moduleFixture.get(AuthTokenService);
  }, 30000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { contains: suffix } } });
    await app.close();
  });

  it("opens a working session of its own on the new phone", async () => {
    const old = await signedInPhone();

    const res = await restore(old.phone);

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({
      id: old.user.id,
      email: old.user.email,
    });
    await post("refresh", { refresh_token: res.body.refresh_token }).expect(
      201,
    );
    // Signing out of the new phone leaves the old one signed in.
    await post("logout", { refresh_token: res.body.refresh_token }).expect(201);
    await post("refresh", { refresh_token: old.refresh_token }).expect(201);
  });

  it("still works once the old phone has rotated its refresh token", async () => {
    const old = await signedInPhone();
    await post("refresh", { refresh_token: old.refresh_token }).expect(201);

    expect((await restore(old.phone)).status).toBe(200);
  });

  it("never accepts the same signed answer twice", async () => {
    const old = await signedInPhone();
    const response = await answerOf(old.phone);
    const answers = await Promise.all([
      post("restore-key/session", { response }),
      post("restore-key/session", { response }),
    ]);

    expect(answers.map((a) => a.status).sort()).toEqual([200, 400]);
    await post("restore-key/session", { response }).expect(400);
  });

  // A thief who registers a key with a stolen session must not outlive the
  // detection of the theft (ADR-0006), even through a second restoration.
  it("closes every restored session when the first one is replayed", async () => {
    const victim = await signedInPhone();
    const first = await restore(victim.phone);
    const phone = new FakeAndroidPhone();
    const { body } = await post(
      "restore-key/options",
      {},
      first.body.access_token,
    );
    await post(
      "restore-key",
      {
        refresh_token: first.body.refresh_token,
        response: phone.create(body.options),
      },
      first.body.access_token,
    ).expect(201);
    const second = await restore(phone);
    const rotated = await post("refresh", {
      refresh_token: second.body.refresh_token,
    }).expect(201);
    await post("refresh", { refresh_token: victim.refresh_token }).expect(201);
    await prisma.refreshToken.updateMany({
      where: { userId: victim.user.id, revoked: true },
      data: { revokedAt: new Date(Date.now() - 60_000) },
    });

    await post("refresh", { refresh_token: victim.refresh_token }).expect(401);

    for (const token of [
      first.body.refresh_token,
      rotated.body.refresh_token,
    ]) {
      await post("refresh", { refresh_token: token }).expect(401);
    }
    expect((await restore(phone)).status).toBe(401);
  });

  it("restores nothing after a sign-out", async () => {
    const old = await signedInPhone();
    await post("logout", { refresh_token: old.refresh_token }).expect(201);

    expect((await restore(old.phone)).status).toBe(401);
  });

  it("restores nothing after a sign-out that keeps the biometric session", async () => {
    const old = await signedInPhone();
    await post("restore-key/forget", {
      refresh_token: old.refresh_token,
    }).expect(200);

    expect((await restore(old.phone)).status).toBe(401);
    await post("refresh", { refresh_token: old.refresh_token }).expect(201);
    await post("restore-key/forget", { refresh_token: "unknown" }).expect(200);
  });

  it("restores nothing for a disabled account", async () => {
    const old = await signedInPhone();
    await prisma.user.update({
      where: { id: old.user.id },
      data: { disabledAt: new Date() },
    });

    expect((await restore(old.phone)).status).toBe(401);
  });

  it("restores nothing after a password reset or a deletion", async () => {
    const reset = await signedInPhone();
    await tokens.revokeAllUserTokens(reset.user.id, {
      stampTokensValidAfter: true,
    });
    expect((await restore(reset.phone)).status).toBe(401);

    const deleted = await signedInPhone();
    await prisma.user.delete({ where: { id: deleted.user.id } });
    expect((await restore(deleted.phone)).status).toBe(401);
  });

  it("restores nothing once the old session has expired", async () => {
    const old = await signedInPhone();
    await prisma.refreshToken.updateMany({
      where: { userId: old.user.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    expect((await restore(old.phone)).status).toBe(401);
  });

  it("refuses to register with another account's session, or none", async () => {
    const mine = await signedInPhone();
    const other = await signedInPhone();
    const phone = new FakeAndroidPhone();
    const { body } = await post("restore-key/options", {}, mine.access_token);

    await post(
      "restore-key",
      {
        refresh_token: other.refresh_token,
        response: phone.create(body.options),
      },
      mine.access_token,
    ).expect(409);
    await post("restore-key/options").expect(401);
    expect((await restore(phone)).status).toBe(401);
  });

  it("keeps one key per session: the new one replaces the old one", async () => {
    const old = await signedInPhone();
    const phone = new FakeAndroidPhone();
    const { body } = await post("restore-key/options", {}, old.access_token);
    await post(
      "restore-key",
      {
        refresh_token: old.refresh_token,
        response: phone.create(body.options),
      },
      old.access_token,
    ).expect(201);

    expect((await restore(old.phone)).status).toBe(401);
    expect((await restore(phone)).status).toBe(200);
  });

  it("purges the keys of ended sessions only", async () => {
    const ended = await signedInPhone();
    const open = await signedInPhone();
    await post("logout", { refresh_token: ended.refresh_token }).expect(201);

    await app.get(SessionCleanupService).manualCleanup();

    const keys = await prisma.restoreKey.findMany({
      where: { userId: { in: [ended.user.id, open.user.id] } },
      select: { userId: true },
      take: 10,
    });
    expect(keys).toEqual([{ userId: open.user.id }]);
  });
});

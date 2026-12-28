import { INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { Test, TestingModule } from "@nestjs/testing";
import { UserRole } from "@prisma/client";
import request from "supertest";
import { AppModule } from "./../src/app.module";
import { CircuitBreakerService } from "./../src/common/circuit-breaker/circuit-breaker.service";
import { LicenseQrService } from "./../src/licenses/qr/license-qr.service";
import {
  FakeGoogleWallet,
  readSaveUrl,
  testGoogleWalletEnv,
} from "./../src/licenses/wallet/fake-google-wallet.mock";
import { GoogleWalletClient } from "./../src/licenses/wallet/google-wallet.client";
import { PrismaService } from "./../src/prisma/prisma.service";
import { AccountDeletionService } from "./../src/users/account-deletion.service";
import { applyE2EOverrides, configureTestApp } from "./test-app.factory";

/**
 * Google Wallet license pass, end to end (#165), against an in-memory Google:
 * the caller only ever gets their own pass, with the QR the check-in accepts.
 */
describe("Google Wallet license pass (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let qrService: LicenseQrService;
  const google = new FakeGoogleWallet();
  const tokens: Record<string, string> = {};

  const server = () => app.getHttpServer() as Parameters<typeof request>[0];
  const createLink = (who: string) =>
    request(server())
      .post("/api/v1/licenses/my/wallet/google")
      .set("Authorization", `Bearer ${tokens[who]}`);
  const cleanUp = async () => {
    await prisma.user.deleteMany({
      where: { email: { endsWith: "@google-wallet-e2e.test" } },
    });
    await prisma.license.deleteMany({
      where: { number: { startsWith: "FFD-GWALLET-" } },
    });
  };

  beforeAll(async () => {
    const config = (values: Record<string, string>) =>
      ({ get: (key: string) => values[key] }) as unknown as ConfigService;
    qrService = new LicenseQrService(
      config({
        QR_SIGNING_SECRET: "e2e-only-qr-signing-secret-0123456789",
        QR_SIGNATURE_MODE: "enforce",
      }),
    );
    const moduleFixture: TestingModule = await applyE2EOverrides(
      Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(LicenseQrService)
        .useValue(qrService)
        .overrideProvider(GoogleWalletClient)
        .useValue(
          new GoogleWalletClient(
            config(testGoogleWalletEnv()),
            new CircuitBreakerService(),
            new JwtService({}),
          ),
        ),
    ).compile();
    app = moduleFixture.createNestApplication();
    await configureTestApp(app);
    await app.init();
    prisma = moduleFixture.get(PrismaService);
    const jwtService = moduleFixture.get(JwtService);
    jest.spyOn(global, "fetch").mockImplementation(google.fetch);

    await cleanUp();
    const day = 86_400_000;
    const people: [string, Date, number | null][] = [
      ["alice", new Date("1990-01-01"), 120],
      ["bob", new Date("1991-01-01"), 120],
      ["old", new Date("1992-01-01"), -3],
      ["none", new Date("1993-01-01"), null],
      ["young", new Date(Date.now() - 14 * 365 * day), 120],
    ];
    for (const [name, birthDate, days] of people) {
      const user = await prisma.user.create({
        data: {
          email: `${name}@google-wallet-e2e.test`,
          password: "hash",
          firstName: name,
          lastName: "Exemple",
          role: UserRole.LICENSEE,
          birthDate,
          ...(days === null
            ? {}
            : {
                license: {
                  create: {
                    number: `FFD-GWALLET-${name}`,
                    validUntil: new Date(Date.now() + days * day),
                    category: "Standard",
                    clubName: "Club Exemple",
                  },
                },
              }),
        },
      });
      tokens[name] = jwtService.sign({
        sub: user.id,
        email: user.email,
        role: user.role,
      });
    }
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await cleanUp();
    await app.close();
  });

  it("tells the app who can add the pass: adults only", async () => {
    for (const [who, expected] of [
      ["alice", true],
      ["young", false],
    ] as const) {
      for (const path of ["users/me", "licenses/my"]) {
        const { body } = await request(server())
          .get(`/api/v1/${path}`)
          .set("Authorization", `Bearer ${tokens[who]}`)
          .expect(200);
        const license = path === "users/me" ? body.license : body;
        expect(license.googleWalletAvailable).toBe(expected);
        // Read to decide, never returned with the license.
        expect(license).not.toHaveProperty("birthDate");
      }
    }
  });

  it("gives each caller their own pass, accepted at the check-in", async () => {
    for (const who of ["alice", "bob"]) {
      const { body } = await createLink(who).expect(201);
      const [{ id }] = readSaveUrl(body.url as string).payload.genericObjects;
      const pass = google.objects.get(id) as {
        header: { defaultValue: { value: string } };
        barcode: { value: string };
      };
      expect(pass.header.defaultValue.value).toBe(`${who} Exemple`);
      expect(qrService.verify(pass.barcode.value)).toMatchObject({
        accepted: true,
        status: "VALID",
        identifier: `FFD-GWALLET-${who}`,
      });
    }
  });

  it("refuses the others without a word to Google", async () => {
    google.calls.length = 0;
    await request(server())
      .post("/api/v1/licenses/my/wallet/google")
      .expect(401);
    await createLink("none").expect(404);
    await createLink("old").expect(422);
    await createLink("young").expect(403);
    expect(google.calls).toEqual([]);
  });

  it("answers 503 when Google is down", async () => {
    google.failures.set("POST token", 500);
    await createLink("alice").expect(503);
    google.failures.clear();
  });

  it("empties the pass of a deleted account, and only that one", async () => {
    const passOf = async (who: string) => {
      const { id } = await prisma.license.findUniqueOrThrow({
        where: { number: `FFD-GWALLET-${who}` },
        select: { id: true },
      });
      return JSON.stringify(
        [...google.objects.values()].find((o) => String(o.id).endsWith(id)),
      );
    };
    expect(await passOf("bob")).toContain("bob Exemple");
    const bob = await prisma.user.findUniqueOrThrow({
      where: { email: "bob@google-wallet-e2e.test" },
      select: { id: true },
    });
    await app.get(AccountDeletionService).deleteAccount(bob.id);

    expect(await passOf("bob")).toContain("INACTIVE");
    expect(await passOf("bob")).not.toMatch(/bob|FFD-GWALLET/);
    expect(await passOf("alice")).toContain("alice Exemple");
  });
});

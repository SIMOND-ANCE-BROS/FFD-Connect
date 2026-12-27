import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import * as Sentry from "@sentry/nestjs";
import { CircuitBreakerService } from "../../common/circuit-breaker/circuit-breaker.service";
import { PrismaService } from "../../prisma/prisma.service";
import { LicenseQrService } from "../qr/license-qr.service";
import {
  FakeGoogleWallet,
  readSaveUrl,
  TEST_CLIENT_EMAIL,
  TEST_ISSUER_ID,
  testGoogleWalletEnv,
} from "./fake-google-wallet.mock";
import { GoogleWalletPassService } from "./google-wallet-pass.service";
import { GoogleWalletClient } from "./google-wallet.client";

jest.mock("@sentry/nestjs", () => ({ captureException: jest.fn() }));

const NOW = new Date("2026-12-26T12:00:00.000Z");
const ADULT = new Date("1990-05-01T00:00:00.000Z");
const MINOR = new Date("2012-05-01T00:00:00.000Z");
const QR_ENV = { QR_SIGNING_SECRET: "unit-only-qr-signing-secret-0123456789" };

const makeLicense = (birthDate: Date | null = ADULT) => ({
  id: "11111111-1111-4111-8111-111111111111",
  number: "FFD-000001",
  validUntil: new Date("2027-08-31T21:59:59.000Z"),
  category: "Standard",
  user: { firstName: "Camille", lastName: "Exemple", birthDate },
});

describe("GoogleWalletPassService", () => {
  let google: FakeGoogleWallet;
  let findUnique: jest.Mock;
  const objectId = `${TEST_ISSUER_ID}.ffd-connect-license-${makeLicense().id}`;

  const setUp = (env: Record<string, string>) => {
    const config = {
      get: (key: string) => env[key],
    } as unknown as ConfigService;
    const qr = new LicenseQrService(config);
    const service = new GoogleWalletPassService(
      { license: { findUnique } } as unknown as PrismaService,
      qr,
      new GoogleWalletClient(
        config,
        new CircuitBreakerService(),
        new JwtService({}),
      ),
    );
    return { service, qr };
  };
  const configured = () => setUp({ ...QR_ENV, ...testGoogleWalletEnv() });

  beforeEach(() => {
    google = new FakeGoogleWallet();
    jest.spyOn(global, "fetch").mockImplementation(google.fetch);
    findUnique = jest.fn().mockResolvedValue(makeLicense());
    jest.mocked(Sentry.captureException).mockClear();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("stores the pass, then returns a signed link that only names it", async () => {
    const { service, qr } = configured();
    const url = await service.createSaveUrl("u1", NOW);

    expect(readSaveUrl(url)).toMatchObject({
      iss: TEST_CLIENT_EMAIL,
      typ: "savetowallet",
      payload: {
        genericObjects: [
          { id: objectId, classId: `${TEST_ISSUER_ID}.ffd-connect-license` },
        ],
      },
    });
    expect(google.objects.get(objectId)).toMatchObject({
      // Same content as the QR of the app.
      barcode: { value: qr.buildQrCode(makeLicense()) },
    });
    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "u1" } }),
    );
  });

  it("updates the same pass after a renewal", async () => {
    const { service } = configured();
    await service.createSaveUrl("u1", NOW);
    findUnique.mockResolvedValue({
      ...makeLicense(),
      validUntil: new Date("2028-08-31T21:59:59.000Z"),
    });
    google.calls.length = 0;
    await service.createSaveUrl("u1", NOW);

    expect(google.calls).toEqual(["POST token", "PUT genericObject"]);
    expect(google.objects.size).toBe(1);
    expect(google.objects.get(objectId)).toMatchObject({
      validTimeInterval: { end: { date: "2028-08-31T22:00:00.000Z" } },
    });
  });

  it("copes with two simultaneous taps", async () => {
    const { service } = configured();
    await Promise.all([
      service.createSaveUrl("u1", NOW),
      service.createSaveUrl("u1", NOW),
    ]);
    expect(google.objects.size).toBe(1);
  });

  it.each([
    ["a minor", MINOR],
    ["an unknown birth date", null],
  ])("sends nothing to Google for %s", async (_, birthDate) => {
    findUnique.mockResolvedValue(makeLicense(birthDate));
    const { service } = configured();
    await expect(service.createSaveUrl("u1", NOW)).rejects.toMatchObject({
      status: 403,
    });
    expect(service.isAvailableFor(birthDate, NOW)).toBe(false);
    expect(google.calls).toEqual([]);
  });

  it("answers 404 without a license and 422 once expired", async () => {
    const { service } = configured();
    findUnique.mockResolvedValue(null);
    await expect(service.createSaveUrl("u1", NOW)).rejects.toMatchObject({
      status: 404,
    });
    findUnique.mockResolvedValue({
      ...makeLicense(),
      validUntil: new Date("2026-08-31T21:59:59.000Z"),
    });
    await expect(service.createSaveUrl("u1", NOW)).rejects.toMatchObject({
      status: 422,
    });
    expect(google.calls).toEqual([]);
  });

  it.each([
    ["the Google key", QR_ENV],
    ["QR signing", testGoogleWalletEnv()],
  ])("boots and stays off without %s", async (_, env) => {
    const { service } = setUp(env);
    expect(service.isAvailableFor(ADULT, NOW)).toBe(false);
    await expect(service.createSaveUrl("u1", NOW)).rejects.toMatchObject({
      status: 503,
    });
    expect(google.calls).toEqual([]);
  });

  it("is offered to an adult once configured", () => {
    expect(configured().service.isAvailableFor(ADULT, NOW)).toBe(true);
  });

  it.each([
    ["POST token", 401],
    ["PUT genericObject", 500],
    ["POST genericClass", 403],
    ["POST genericObject", 400],
  ])("answers 503 and reports when %s fails", async (step, status) => {
    google.failures.set(step, status);
    const { service } = configured();
    await expect(service.createSaveUrl("u1", NOW)).rejects.toMatchObject({
      status: 503,
    });
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
    const [error] = jest.mocked(Sentry.captureException).mock.calls[0];
    expect((error as Error).message).toMatch(new RegExp(` ${status}$`));
  });

  it("answers 503 within the time limit when Google hangs", async () => {
    google.failures.set("POST token", "hang");
    const { service } = configured();
    jest.useFakeTimers();
    const result = expect(
      service.createSaveUrl("u1", NOW),
    ).rejects.toMatchObject({ status: 503 });
    await jest.advanceTimersByTimeAsync(10_000);
    await result;
  });

  describe("once the account is deleted", () => {
    it("empties the pass: no name, number, dates or QR left", async () => {
      const { service } = configured();
      await service.createSaveUrl("u1", NOW);
      const licenseId = await service.findLicenseToErase("u1");
      expect(licenseId).toBe(makeLicense().id);
      await service.erasePass(licenseId as string);

      const left = google.objects.get(objectId);
      expect(left).toMatchObject({ id: objectId, state: "INACTIVE" });
      expect(left).not.toHaveProperty("barcode");
      expect(left).not.toHaveProperty("textModulesData");
      expect(JSON.stringify(left)).not.toMatch(/Camille|Exemple|FFD-000001/);
    });

    it("creates nothing for a pass that was never added", async () => {
      const { service } = configured();
      await service.erasePass(makeLicense().id);
      expect(google.objects.size).toBe(0);
      expect(Sentry.captureException).not.toHaveBeenCalled();
    });

    it.each([
      ["a minor", makeLicense(MINOR)],
      ["an unknown birth date", makeLicense(null)],
      ["no licence", null],
    ])("has nothing to erase for %s", async (_, license) => {
      findUnique.mockResolvedValue(license);
      const { service } = configured();
      await expect(service.findLicenseToErase("u1")).resolves.toBeNull();
    });

    it("does nothing while the feature is off", async () => {
      const { service } = setUp(QR_ENV);
      await expect(service.findLicenseToErase("u1")).resolves.toBeNull();
      await service.erasePass(makeLicense().id);
      expect(findUnique).not.toHaveBeenCalled();
      expect(google.calls).toEqual([]);
    });

    it("reports a failure, by licence id only, without throwing", async () => {
      google.failures.set("PUT genericObject", 500);
      const { service } = configured();
      await expect(
        service.erasePass(makeLicense().id),
      ).resolves.toBeUndefined();
      expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), {
        extra: { licenseId: makeLicense().id },
      });
    });
  });

  it("stops calling Google after repeated failures", async () => {
    google.failures.set("POST token", 500);
    const { service } = configured();
    for (let i = 0; i < 8; i++) {
      await expect(service.createSaveUrl("u1", NOW)).rejects.toMatchObject({
        status: 503,
      });
    }
    expect(google.calls.length).toBeLessThan(8);
  });
});

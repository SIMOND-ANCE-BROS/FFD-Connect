import { PRODUCTION_BCRYPT_ROUNDS } from "../../test/mocks/bcrypt.mock";
import { emailLookupFor } from "../../test/mocks/email-lookup.mock";
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { Test } from "@nestjs/testing";
import { Prisma } from "@prisma/client";
import * as bcrypt from "bcrypt";
import { BETA_LICENSE_PLACEHOLDER_CATEGORY } from "../licenses/beta-license-placeholder";
import { PrismaService } from "../prisma/prisma.service";
import { PRIVACY_POLICY_VERSION } from "../privacy-policy/privacy-policy-version";
import {
  erasedResultIdentitySelect,
  licenseClaimSelect,
} from "../utils/prisma-selects";
import { erasedLicenceFingerprint } from "../utils/results-pseudonym";
import { AuthService, LICENCE_NOT_CLAIMABLE_MESSAGE } from "./auth.service";
import { AuthTokenService } from "./auth-token.service";
import { syncUserDisciplines } from "../disciplines/user-disciplines.sync";

// Dual write of the disciplines (#1023): its rows are covered on a real
// database (test/user-discipline-dual-write.integration-spec.ts); here only
// the call, inside the registration transaction, is checked.
jest.mock("../disciplines/user-disciplines.sync", () => ({
  ...jest.requireActual<object>("../disciplines/user-disciplines.sync"),
  syncUserDisciplines: jest.fn().mockResolvedValue(undefined),
}));

// Real hashes at the minimum cost: cost 12 ran these tests past their budget
// under load (#546). The requested cost is asserted below.
jest.mock("bcrypt", () =>
  jest
    .requireActual<
      typeof import("../../test/mocks/bcrypt.mock")
    >("../../test/mocks/bcrypt.mock")
    .cheapBcrypt(),
);

describe("AuthService.register", () => {
  let authService: AuthService;
  let prisma: {
    user: {
      findUnique: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
    license: { findUnique: jest.Mock; update: jest.Mock };
    erasedResultIdentity: { findUnique: jest.Mock };
    $transaction: jest.Mock;
    $queryRaw: jest.Mock;
  };
  let authTokenService: { createRefreshToken: jest.Mock };
  let configService: { get: jest.Mock };

  beforeEach(async () => {
    jest.mocked(syncUserDisciplines).mockClear();
    prisma = {
      user: {
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn().mockResolvedValue({}),
      },
      license: { findUnique: jest.fn(), update: jest.fn() },
      // No account ever held the number by default (#897).
      erasedResultIdentity: { findUnique: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn(),
      // E-mail lookup (#465): the address is free by default.
      $queryRaw: jest.fn().mockResolvedValue([]),
    };
    // The licence is linked at once only under BETA_AUTO_LICENSE (#987); the
    // proof flow has its own describe, with the flag off.
    configService = {
      get: jest.fn((name: string) =>
        name === "BETA_AUTO_LICENSE" ? "true" : undefined,
      ),
    };
    authTokenService = {
      createRefreshToken: jest.fn().mockResolvedValue({ token: "refresh-tok" }),
    };

    const module = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prisma },
        {
          provide: JwtService,
          useValue: { sign: jest.fn().mockReturnValue("jwt-tok") },
        },
        { provide: AuthTokenService, useValue: authTokenService },
        { provide: ConfigService, useValue: configService },
      ],
    }).compile();

    authService = module.get(AuthService);
  });

  // Relative to now, never a literal: a hardcoded date silently turns this
  // fixture into an expired licence once it passes, and register() then throws
  // instead of succeeding (it did, on 2026-08-31).
  const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

  const validLicense = {
    id: "lic-1",
    number: "FFD-2025-001",
    validUntil: new Date(Date.now() + ONE_YEAR_MS),
    category: "Latin",
    clubName: "Club Paris Danse",
    userId: null,
    releasedAt: null,
  };

  it("registers a new user with a valid unclaimed license", async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.license.findUnique.mockResolvedValue(validLicense);
    const userCreate = jest.fn();
    prisma.$transaction.mockImplementation(
      async (fn: (tx: unknown) => Promise<unknown>) => {
        const tx = {
          club: { findMany: jest.fn().mockResolvedValue([]) },
          user: {
            create: userCreate.mockResolvedValue({
              id: "user-1",
              email: "test@example.com",
              firstName: "",
              lastName: "Dupont",
              role: "LICENSEE",
              clubId: null,
              clubName: "Club Paris Danse",
              category: "Latin",
              ageGroup: null,
              passportLevelLatin: null,
              passportLevelStandard: null,
            }),
          },
          license: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
          retiredLicenseNumber: {
            updateMany: jest.fn().mockResolvedValue({ count: 0 }),
          },
        };
        return fn(tx);
      },
    );

    const result = await authService.register(
      "Test@Example.COM",
      "MonPass1!abc",
      "FFD-2025-001",
      "Dupont",
    );

    expect(result.access_token).toBe("jwt-tok");
    expect(result.refresh_token).toBe("refresh-tok");
    expect(result.user.email).toBe("test@example.com");
    expect(result.user.clubName).toBe("Club Paris Danse");
    // Stored as a bcrypt hash of the chosen password, at the production cost.
    expect(bcrypt.hash).toHaveBeenCalledWith(
      "MonPass1!abc",
      PRODUCTION_BCRYPT_ROUNDS,
    );
    const { password } = userCreate.mock.calls[0][0].data;
    expect(password).toMatch(/^\$2[aby]\$/);
    await expect(bcrypt.compare("MonPass1!abc", password)).resolves.toBe(true);
  });

  it("logs the new account by id, never by licence number (RGPD, #529)", async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.license.findUnique.mockResolvedValue(validLicense);
    prisma.$transaction.mockImplementation(
      async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          club: { findMany: jest.fn().mockResolvedValue([]) },
          user: {
            create: jest.fn().mockResolvedValue({
              id: "user-1",
              email: "test@example.com",
              firstName: "Jeanne",
              lastName: "Dupont",
              role: "LICENSEE",
            }),
          },
          license: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
          retiredLicenseNumber: {
            updateMany: jest.fn().mockResolvedValue({ count: 0 }),
          },
        }),
    );
    const logSpy = jest
      .spyOn(
        (authService as unknown as { logger: { log: jest.Mock } }).logger,
        "log",
      )
      .mockImplementation(() => undefined);

    await authService.register(
      "test@example.com",
      "MonPass1!abc",
      "FFD-2025-001",
      "Dupont",
    );

    expect(logSpy).toHaveBeenCalledWith(
      { userId: "user-1", birthDateResolved: false, licenceLinked: true },
      "New user registered",
    );
    const logged = JSON.stringify(logSpy.mock.calls);
    expect(logged).not.toContain("FFD-2025-001");
    expect(logged).not.toContain("Dupont");
    expect(logged).not.toContain("test@example.com");
  });

  it("rejects if email already exists", async () => {
    prisma.$queryRaw.mockResolvedValue([
      { id: "existing", email: "taken@example.com" },
    ]);

    await expect(
      authService.register(
        "taken@example.com",
        "MonPass1!abc",
        "FFD-2025-001",
        "Dupont",
      ),
    ).rejects.toThrow(ConflictException);
  });

  it("rejects an address already used with another casing (#465)", async () => {
    // A legacy mixed-case row: the normalised address would collide with it.
    prisma.$queryRaw.mockResolvedValue([
      { id: "legacy", email: "Taken@Example.com" },
    ]);

    await expect(
      authService.register(
        " Taken@Example.com ",
        "MonPass1!abc",
        "FFD-2025-001",
        "Dupont",
      ),
    ).rejects.toThrow(ConflictException);
    expect(prisma.$queryRaw).toHaveBeenCalledWith(
      emailLookupFor("taken@example.com"),
    );
    expect(prisma.license.findUnique).not.toHaveBeenCalled();
  });

  const failCreation = (err: Error) =>
    prisma.$transaction.mockImplementation(
      (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          club: { findMany: jest.fn().mockResolvedValue([]) },
          user: { create: jest.fn().mockRejectedValue(err) },
          license: { updateMany: jest.fn(), create: jest.fn() },
          retiredLicenseNumber: { updateMany: jest.fn() },
        }),
    );

  it("answers 409, not 500, when a concurrent registration wins the address (#465)", async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.license.findUnique.mockResolvedValue({
      id: "lic-1",
      number: "FFD-2025-001",
      userId: null,
      lastName: "Dupont",
      clubName: null,
      category: null,
      validUntil: new Date("2099-01-01"),
    });
    failCreation(
      new Prisma.PrismaClientKnownRequestError("Unique constraint", {
        code: "P2002",
        clientVersion: "7.0.0",
      }),
    );

    await expect(
      authService.register(
        "Race@Example.com",
        "MonPass1!abc",
        "FFD-2025-001",
        "Dupont",
      ),
    ).rejects.toThrow(
      new ConflictException("Un compte existe déjà avec cet email"),
    );
  });

  it("rethrows any other error of the account creation", async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.license.findUnique.mockResolvedValue({
      id: "lic-1",
      number: "FFD-2025-001",
      userId: null,
      lastName: "Dupont",
      clubName: null,
      category: null,
      validUntil: new Date("2099-01-01"),
    });
    failCreation(new Error("db down"));

    await expect(
      authService.register(
        "new@example.com",
        "MonPass1!abc",
        "FFD-2025-001",
        "Dupont",
      ),
    ).rejects.toThrow("db down");
  });

  it("rejects if license number not found", async () => {
    configService.get.mockReturnValue(undefined);
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.license.findUnique.mockResolvedValue(null);

    await expect(
      authService.register(
        "new@example.com",
        "MonPass1!abc",
        "INVALID-NUM",
        "Dupont",
      ),
    ).rejects.toThrow(NotFoundException);
  });

  it("rejects if license already claimed", async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.license.findUnique.mockResolvedValue({
      ...validLicense,
      userId: "other-user",
    });

    await expect(
      authService.register(
        "new@example.com",
        "MonPass1!abc",
        "FFD-2025-001",
        "Dupont",
      ),
    ).rejects.toThrow(ConflictException);
  });

  it("rejects if license expired", async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.license.findUnique.mockResolvedValue({
      ...validLicense,
      validUntil: new Date("2020-01-01"),
    });

    await expect(
      authService.register(
        "new@example.com",
        "MonPass1!abc",
        "FFD-2025-001",
        "Dupont",
      ),
    ).rejects.toThrow(BadRequestException);
  });

  describe("licence expiry follows the Paris calendar day (#384)", () => {
    // Only Date is faked: bcrypt and Nest keep their real timers.
    const fakeNow = (iso: string) =>
      jest.useFakeTimers({
        now: new Date(iso),
        doNotFake: [
          "nextTick",
          "setImmediate",
          "clearImmediate",
          "setTimeout",
          "clearTimeout",
          "setInterval",
          "clearInterval",
          "queueMicrotask",
          "hrtime",
          "performance",
        ],
      });

    afterEach(() => jest.useRealTimers());

    beforeEach(() => {
      prisma.user.findUnique.mockResolvedValue(null);
      // 10:00 Paris (CEST) on 2026-10-12.
      prisma.license.findUnique.mockResolvedValue({
        ...validLicense,
        validUntil: new Date("2026-10-12T08:00:00Z"),
      });
      prisma.$transaction.mockImplementation(
        async (fn: (tx: unknown) => Promise<unknown>) =>
          fn({
            club: { findMany: jest.fn().mockResolvedValue([]) },
            user: {
              create: jest.fn().mockResolvedValue({
                id: "user-1",
                email: "new@example.com",
                role: "LICENSEE",
              }),
            },
            license: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
            retiredLicenseNumber: {
              updateMany: jest.fn().mockResolvedValue({ count: 0 }),
            },
          }),
      );
    });

    const register = () =>
      authService.register(
        "new@example.com",
        "MonPass1!abc",
        "FFD-2025-001",
        "Dupont",
      );

    it("accepts the licence at 23:00 Paris on the day of validUntil", async () => {
      fakeNow("2026-10-12T21:00:00Z");

      await expect(register()).resolves.toMatchObject({
        access_token: "jwt-tok",
      });
    });

    it("rejects the licence at 00:01 Paris the next day", async () => {
      fakeNow("2026-10-12T22:01:00Z");

      await expect(register()).rejects.toThrow(
        new BadRequestException(
          "Cette licence a expiré. Contactez votre club pour le renouvellement.",
        ),
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  it("rejects weak password", async () => {
    await expect(
      authService.register("new@example.com", "weak", "FFD-2025-001", "Dupont"),
    ).rejects.toThrow(BadRequestException);
  });

  it("normalizes email to lowercase", async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.license.findUnique.mockResolvedValue(validLicense);
    prisma.$transaction.mockImplementation(
      async (fn: (tx: unknown) => Promise<unknown>) => {
        const createMock = jest.fn().mockResolvedValue({
          id: "user-1",
          email: "upper@example.com",
          firstName: "",
          lastName: "Dupont",
          role: "LICENSEE",
          clubId: null,
          clubName: "Club Paris Danse",
          category: "Latin",
          ageGroup: null,
          passportLevelLatin: null,
          passportLevelStandard: null,
        });
        const tx = {
          club: { findMany: jest.fn().mockResolvedValue([]) },
          user: { create: createMock },
          license: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
          retiredLicenseNumber: {
            updateMany: jest.fn().mockResolvedValue({ count: 0 }),
          },
        };
        const result = await fn(tx);
        // Verify the email was normalized
        expect(createMock).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              email: "upper@example.com",
              emailNormalized: "upper@example.com", // lookup key (#526)
            }),
          }),
        );
        return result;
      },
    );

    await authService.register(
      "UPPER@EXAMPLE.COM",
      "MonPass1!abc",
      "FFD-2025-001",
      "Dupont",
    );

    // The uniqueness check looks the normalised address up (#465)
    expect(prisma.$queryRaw).toHaveBeenCalledWith(
      emailLookupFor("upper@example.com"),
    );
  });
  describe("birthDate derived from the licence number (#60)", () => {
    const createdUser = {
      id: "user-1",
      email: "new@example.com",
      firstName: "",
      lastName: "Dupont",
      role: "LICENSEE",
      clubId: null,
      clubName: "Club Paris Danse",
      category: "Latin",
      ageGroup: null,
      passportLevelLatin: null,
      passportLevelStandard: null,
    };

    /** Registers against `number` and returns the `tx.user.create` mock. */
    const registerWithLicenseNumber = async (number: string) => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.license.findUnique.mockResolvedValue({ ...validLicense, number });
      const createMock = jest.fn().mockResolvedValue(createdUser);
      prisma.$transaction.mockImplementation(
        async (fn: (tx: unknown) => Promise<unknown>) =>
          fn({
            club: { findMany: jest.fn().mockResolvedValue([]) },
            user: { create: createMock },
            license: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
            retiredLicenseNumber: {
              updateMany: jest.fn().mockResolvedValue({ count: 0 }),
            },
          }),
      );

      await authService.register(
        "new@example.com",
        "MonPass1!abc",
        number,
        "Dupont",
      );
      return createMock;
    };

    const birthDateOf = (createMock: jest.Mock): unknown =>
      createMock.mock.calls[0][0].data.birthDate;

    it("records the current privacy policy as seen: no update notice right after sign-up (#734)", async () => {
      const createMock = await registerWithLicenseNumber("20051203-dup-ga42");

      expect(createMock.mock.calls[0][0].data.privacyPolicySeenVersion).toBe(
        PRIVACY_POLICY_VERSION,
      );
    });

    it("stores the date encoded in a conforming number", async () => {
      const createMock = await registerWithLicenseNumber("20051203-dup-ga42");

      expect(birthDateOf(createMock)).toEqual(
        new Date("2005-12-03T00:00:00.000Z"),
      );
    });

    // Regression guard for #60: a number that does not carry a date must leave
    // birthDate null. null means "we do not know" — never "adult" (see #61/#23).
    it.each([
      ["the test fixture number", "TEST-LICENSEE-001"],
      ["a legacy-grammar number", "FFD-2025-001"],
      ["an impossible encoded date", "20250231-dup-ga42"],
    ])("leaves birthDate null for %s", async (_label, number) => {
      const createMock = await registerWithLicenseNumber(number);

      expect(birthDateOf(createMock)).toBe(null);
    });

    it("derives the date from the stored licence, not from user input", async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.license.findUnique.mockResolvedValue({
        ...validLicense,
        number: "20051203-dup-ga42",
      });
      const createMock = jest.fn().mockResolvedValue(createdUser);
      prisma.$transaction.mockImplementation(
        async (fn: (tx: unknown) => Promise<unknown>) =>
          fn({
            club: { findMany: jest.fn().mockResolvedValue([]) },
            user: { create: createMock },
            license: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
            retiredLicenseNumber: {
              updateMany: jest.fn().mockResolvedValue({ count: 0 }),
            },
          }),
      );

      await authService.register(
        "new@example.com",
        "MonPass1!abc",
        "  20051203-DUP-GA42  ",
        "Dupont",
      );

      expect(birthDateOf(createMock)).toEqual(
        new Date("2005-12-03T00:00:00.000Z"),
      );
    });
  });

  describe("discipline copied from the licence (#555)", () => {
    /** Registers against a licence of `category`; returns the stored User.category. */
    const registeredCategory = async (category: string): Promise<unknown> => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.license.findUnique.mockResolvedValue({
        ...validLicense,
        category,
      });
      // Echoes the stored category, as the real create does.
      const createMock = jest
        .fn()
        .mockImplementation(({ data }: { data: { category: unknown } }) =>
          Promise.resolve({
            id: "user-1",
            email: "new@example.com",
            firstName: "",
            lastName: "Dupont",
            role: "LICENSEE",
            clubId: null,
            clubName: "Club Paris Danse",
            category: data.category,
            ageGroup: null,
            passportLevelLatin: null,
            passportLevelStandard: null,
          }),
        );
      prisma.$transaction.mockImplementation(
        async (fn: (tx: unknown) => Promise<unknown>) =>
          fn({
            club: { findMany: jest.fn().mockResolvedValue([]) },
            user: { create: createMock },
            license: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
            retiredLicenseNumber: {
              updateMany: jest.fn().mockResolvedValue({ count: 0 }),
            },
          }),
      );

      await authService.register(
        "new@example.com",
        "MonPass1!abc",
        validLicense.number,
        "Dupont",
      );
      return createMock.mock.calls[0][0].data.category;
    };

    it.each([
      ["Latin", "Latin"],
      ["Standard", "Standard"],
      ["Ten Dance", "Ten Dance"],
      [" latines ", "Latin"],
    ])(
      "copies the federation discipline %p as %p",
      async (category, expected) => {
        expect(await registeredCategory(category)).toBe(expected);
        // Dual write (#1023) in the same transaction as the account.
        expect(syncUserDisciplines).toHaveBeenCalledTimes(1);
        expect(syncUserDisciplines).toHaveBeenCalledWith(
          expect.objectContaining({ user: expect.any(Object) }),
          "user-1",
        );
      },
    );

    it.each([
      ["the beta placeholder", BETA_LICENSE_PLACEHOLDER_CATEGORY],
      ["an unknown value", "Adulte"],
      ["a blank value", "  "],
    ])(
      "leaves User.category null (unknown) for %s",
      async (_label, category) => {
        expect(await registeredCategory(category)).toBeNull();
        // No declared discipline: nothing to mirror (#1023).
        expect(syncUserDisciplines).not.toHaveBeenCalled();
      },
    );
  });

  describe("BETA_AUTO_LICENSE (staging only)", () => {
    const createdUser = {
      id: "user-beta",
      email: "beta@example.com",
      firstName: "",
      lastName: "Testeur",
      role: "LICENSEE",
      clubId: null,
      clubName: "Club bêta-test (licence auto-créée)",
      category: null,
      ageGroup: null,
      passportLevelLatin: null,
      passportLevelStandard: null,
    };

    const enableFlag = (value: string | undefined) =>
      configService.get.mockImplementation((key: string) =>
        key === "BETA_AUTO_LICENSE" ? value : undefined,
      );

    /** Runs the transaction callback against a fake tx and exposes its mocks. */
    const mockTransaction = (licenseCreate: jest.Mock) => {
      const tx = {
        club: { findMany: jest.fn().mockResolvedValue([]) },
        user: { create: jest.fn().mockResolvedValue(createdUser) },
        license: {
          create: licenseCreate,
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        retiredLicenseNumber: {
          updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        },
      };
      prisma.$transaction.mockImplementation(
        async (fn: (t: unknown) => Promise<unknown>) => fn(tx),
      );
      return tx;
    };

    it.each([undefined, "false", "TRUE", "1", ""])(
      "keeps the 404 for an unknown number when the flag is %p",
      async (value) => {
        enableFlag(value);
        prisma.user.findUnique.mockResolvedValue(null);
        prisma.license.findUnique.mockResolvedValue(null);

        await expect(
          authService.register(
            "new@example.com",
            "MonPass1!abc",
            "UNKNOWN-1",
            "Dupont",
          ),
        ).rejects.toThrow(NotFoundException);
        expect(prisma.$transaction).not.toHaveBeenCalled();
      },
    );

    it("auto-creates the license and links the new user when the flag is on", async () => {
      enableFlag("true");
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.license.findUnique.mockResolvedValue(null);
      const tx = mockTransaction(
        jest.fn().mockResolvedValue({ id: "lic-new" }),
      );
      const logSpy = jest
        .spyOn(
          (authService as unknown as { logger: { log: jest.Mock } }).logger,
          "log",
        )
        .mockImplementation(() => undefined);
      const before = Date.now();

      const result = await authService.register(
        "beta@example.com",
        "MonPass1!abc",
        "  20990101-beta-01  ",
        "Testeur",
      );

      expect(prisma.license.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { number: "20990101-beta-01" } }),
      );
      expect(tx.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          // Unknown discipline: never declared "Ten Dance" by default (#555).
          data: expect.objectContaining({
            category: null,
            clubName: "Club bêta-test (licence auto-créée)",
          }),
        }),
      );
      expect(tx.license.updateMany).not.toHaveBeenCalled();
      expect(tx.license.create).toHaveBeenCalledTimes(1);
      const createArgs = tx.license.create.mock.calls[0][0] as {
        data: {
          number: string;
          validUntil: Date;
          category: string;
          clubName: string;
          userId: string;
        };
      };
      expect(createArgs.data).toMatchObject({
        number: "20990101-beta-01",
        category: BETA_LICENSE_PLACEHOLDER_CATEGORY,
        clubName: "Club bêta-test (licence auto-créée)",
        userId: "user-beta",
      });
      const ONE_DAY_MS = 24 * 60 * 60 * 1000;
      const delta = createArgs.data.validUntil.getTime() - before;
      expect(delta).toBeGreaterThan(ONE_YEAR_MS - ONE_DAY_MS);
      expect(delta).toBeLessThan(ONE_YEAR_MS + ONE_DAY_MS);

      expect(result.access_token).toBe("jwt-tok");
      expect(result.user.licenseNumber).toBe("20990101-beta-01");
      expect(logSpy).toHaveBeenCalledWith(
        { userId: "user-beta" },
        expect.stringContaining("auto-created"),
      );
      // The licence number identifies a person: never logged (RGPD, #529).
      expect(JSON.stringify(logSpy.mock.calls)).not.toContain("20990101");
    });

    it("rejects a blank number instead of auto-creating it", async () => {
      enableFlag("true");
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.license.findUnique.mockResolvedValue(null);

      await expect(
        authService.register(
          "new@example.com",
          "MonPass1!abc",
          "   ",
          "Dupont",
        ),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("rejects an over-long number instead of auto-creating it", async () => {
      enableFlag("true");
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.license.findUnique.mockResolvedValue(null);

      await expect(
        authService.register(
          "new@example.com",
          "MonPass1!abc",
          "x".repeat(51),
          "Dupont",
        ),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("still rejects an already-claimed license with 409", async () => {
      enableFlag("true");
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.license.findUnique.mockResolvedValue({
        ...validLicense,
        userId: "other-user",
      });

      await expect(
        authService.register(
          "new@example.com",
          "MonPass1!abc",
          "FFD-2025-001",
          "Dupont",
        ),
      ).rejects.toThrow(ConflictException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("still rejects an expired license with 400", async () => {
      enableFlag("true");
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.license.findUnique.mockResolvedValue({
        ...validLicense,
        validUntil: new Date("2020-01-01"),
      });

      await expect(
        authService.register(
          "new@example.com",
          "MonPass1!abc",
          "FFD-2025-001",
          "Dupont",
        ),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("links an existing unclaimed license without creating one", async () => {
      enableFlag("true");
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.license.findUnique.mockResolvedValue(validLicense);
      const tx = mockTransaction(jest.fn());

      await authService.register(
        "new@example.com",
        "MonPass1!abc",
        "FFD-2025-001",
        "Dupont",
      );

      expect(tx.license.create).not.toHaveBeenCalled();
      expect(tx.license.updateMany).toHaveBeenCalledWith({
        where: { id: "lic-1", userId: null, releasedAt: null },
        data: { id: expect.any(String), userId: "user-beta" },
      });
    });

    it("maps a lost unique-constraint race to 409", async () => {
      enableFlag("true");
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.license.findUnique.mockResolvedValue(null);
      mockTransaction(
        jest
          .fn()
          .mockRejectedValue(
            new Prisma.PrismaClientKnownRequestError(
              "Unique constraint failed on the fields: (`number`)",
              { code: "P2002", clientVersion: "test" },
            ),
          ),
      );

      await expect(
        authService.register(
          "new@example.com",
          "MonPass1!abc",
          "20990101-beta-01",
          "Dupont",
        ),
      ).rejects.toThrow(ConflictException);
    });

    it("propagates other errors from the license creation", async () => {
      enableFlag("true");
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.license.findUnique.mockResolvedValue(null);
      const boom = new Error("db down");
      mockTransaction(jest.fn().mockRejectedValue(boom));

      await expect(
        authService.register(
          "new@example.com",
          "MonPass1!abc",
          "20990101-beta-01",
          "Dupont",
        ),
      ).rejects.toBe(boom);
    });
  });

  describe("re-linking an existing licence (#881)", () => {
    const newUser = {
      id: "user-new",
      email: "new@example.com",
      firstName: "",
      lastName: "Dupont",
      role: "LICENSEE",
      clubId: null,
      clubName: "Club Paris Danse",
      category: "Latin",
      ageGroup: null,
      passportLevelLatin: null,
      passportLevelStandard: null,
    };

    const mockLinkTransaction = (licenseUpdate: jest.Mock) => {
      const tx = {
        club: {
          findMany: jest.fn().mockResolvedValue([]),
          findFirst: jest.fn().mockResolvedValue(null),
        },
        user: { create: jest.fn().mockResolvedValue(newUser) },
        license: { updateMany: licenseUpdate },
        retiredLicenseNumber: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
      };
      prisma.$transaction.mockImplementation(
        async (fn: (t: unknown) => Promise<unknown>) => fn(tx),
      );
      return tx;
    };

    const register = () =>
      authService.register(
        "new@example.com",
        "MonPass1!abc",
        "FFD-2025-001",
        "Dupont",
      );

    it("gives the licence a new id, so QR codes of a previous holder never designate the new account", async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.license.findUnique.mockResolvedValue(validLicense);
      const tx = mockLinkTransaction(jest.fn().mockResolvedValue({ count: 1 }));

      await register();

      const call = tx.license.updateMany.mock.calls[0][0];
      expect(call.where).toEqual({
        id: "lic-1",
        userId: null,
        releasedAt: null,
      });
      expect(call.data.userId).toBe("user-new");
      expect(call.data.id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
      expect(call.data.id).not.toBe("lic-1");
      // The numbers the licence carried before follow it.
      expect(tx.retiredLicenseNumber.updateMany).toHaveBeenCalledWith({
        where: { licenseId: "lic-1" },
        data: { licenseId: call.data.id },
      });
    });

    it("links the new account to the active club the licence names (#625)", async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.license.findUnique.mockResolvedValue(validLicense);
      const tx = mockLinkTransaction(jest.fn().mockResolvedValue({ count: 1 }));
      tx.club.findMany.mockResolvedValue([{ id: "club-1" }]);
      tx.club.findFirst.mockResolvedValue({ id: "club-1" });

      await register();

      expect(tx.user.create.mock.calls[0][0].data).toMatchObject({
        clubId: "club-1",
        clubName: validLicense.clubName,
      });
    });

    it("answers 409 when a concurrent registration linked the licence first", async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.license.findUnique.mockResolvedValue(validLicense);
      // The conditional link matched no row: the licence is no longer free.
      const tx = mockLinkTransaction(jest.fn().mockResolvedValue({ count: 0 }));

      await expect(register()).rejects.toThrow(ConflictException);
      expect(tx.retiredLicenseNumber.updateMany).not.toHaveBeenCalled();
      expect(authTokenService.createRefreshToken).not.toHaveBeenCalled();
    });

    it("propagates any other error of the link", async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.license.findUnique.mockResolvedValue(validLicense);
      const boom = new Error("db down");
      mockLinkTransaction(jest.fn().mockRejectedValue(boom));

      await expect(register()).rejects.toBe(boom);
    });
  });

  describe("licence released by a deleted account (#897)", () => {
    // A fake key (not a secret): only its length matters.
    const KEY = "k".repeat(40);

    const newUser = {
      id: "user-new",
      email: "new@example.com",
      firstName: "",
      lastName: "Dupont",
      role: "LICENSEE",
      clubId: null,
      clubName: "Club Paris Danse",
      category: "Latin",
      ageGroup: null,
      passportLevelLatin: null,
      passportLevelStandard: null,
    };

    const mockLinkTransaction = () => {
      const tx = {
        club: { findMany: jest.fn().mockResolvedValue([]) },
        user: { create: jest.fn().mockResolvedValue(newUser) },
        license: {
          create: jest.fn().mockResolvedValue({ id: "lic-new" }),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        retiredLicenseNumber: {
          updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        },
      };
      prisma.$transaction.mockImplementation(
        async (fn: (t: unknown) => Promise<unknown>) => fn(tx),
      );
      return tx;
    };

    const configure = (values: Record<string, string>) =>
      configService.get.mockImplementation(
        (key: string) => ({ BETA_AUTO_LICENSE: "true", ...values })[key],
      );

    const register = (number = "FFD-2025-001") =>
      authService.register("new@example.com", "MonPass1!abc", number, "Dupont");

    beforeEach(() => {
      prisma.user.findUnique.mockResolvedValue(null);
      configure({ RESULTS_PSEUDONYMISATION_KEY: KEY });
    });

    it("reads the licence with the shared claim select, release date included", async () => {
      prisma.license.findUnique.mockResolvedValue(validLicense);
      mockLinkTransaction();

      await register();

      expect(prisma.license.findUnique).toHaveBeenCalledWith({
        where: { number: "FFD-2025-001" },
        select: licenseClaimSelect,
      });
      expect(licenseClaimSelect).toMatchObject({ releasedAt: true });
    });

    const warnSpy = () =>
      jest
        .spyOn(
          (authService as unknown as { logger: { warn: jest.Mock } }).logger,
          "warn",
        )
        .mockImplementation(() => undefined);

    it("refuses a licence marked released at the deletion of its account, with 409", async () => {
      prisma.license.findUnique.mockResolvedValue({
        ...validLicense,
        releasedAt: new Date("2026-11-01T10:00:00Z"),
      });

      const attempt = register();
      await expect(attempt).rejects.toThrow(ConflictException);
      await expect(attempt).rejects.toThrow(LICENCE_NOT_CLAIMABLE_MESSAGE);
      expect(prisma.$transaction).not.toHaveBeenCalled();
      // The column settles it: no fingerprint lookup needed.
      expect(prisma.erasedResultIdentity.findUnique).not.toHaveBeenCalled();
      expect(authTokenService.createRefreshToken).not.toHaveBeenCalled();
    });

    it("refuses a licence whose number was erased with a deleted account before #897", async () => {
      prisma.license.findUnique.mockResolvedValue(validLicense);
      prisma.erasedResultIdentity.findUnique.mockResolvedValue({
        fingerprint: "f",
        createdAt: new Date("2026-10-01T10:00:00Z"),
      });

      await expect(register()).rejects.toThrow(
        new ConflictException(LICENCE_NOT_CLAIMABLE_MESSAGE),
      );
      // Same fingerprint as the deletion writes (#652), never the number.
      expect(prisma.erasedResultIdentity.findUnique).toHaveBeenCalledWith({
        where: { fingerprint: erasedLicenceFingerprint(KEY, "FFD-2025-001") },
        select: erasedResultIdentitySelect,
      });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("still links a licence no account ever held", async () => {
      prisma.license.findUnique.mockResolvedValue(validLicense);
      const tx = mockLinkTransaction();

      const result = await register();

      expect(prisma.erasedResultIdentity.findUnique).toHaveBeenCalledTimes(1);
      expect(tx.license.updateMany).toHaveBeenCalledWith({
        where: { id: "lic-1", userId: null, releasedAt: null },
        data: { id: expect.any(String), userId: "user-new" },
      });
      expect(result.access_token).toBe("jwt-tok");
    });

    it("skips the fingerprint lookup without a pseudonymisation key (production unset)", async () => {
      configure({ NODE_ENV: "production" });
      prisma.license.findUnique.mockResolvedValue(validLicense);
      const tx = mockLinkTransaction();

      await register();

      expect(prisma.erasedResultIdentity.findUnique).not.toHaveBeenCalled();
      expect(tx.license.updateMany).toHaveBeenCalledTimes(1);
    });

    it("skips the fingerprint lookup for a stored number not shaped like a licence number", async () => {
      prisma.license.findUnique.mockResolvedValue({
        ...validLicense,
        number: "#odd",
      });
      const tx = mockLinkTransaction();

      await register("#odd");

      expect(prisma.erasedResultIdentity.findUnique).not.toHaveBeenCalled();
      expect(tx.license.updateMany).toHaveBeenCalledTimes(1);
    });

    it("answers a released licence exactly like a linked one: never reveals a deleted account", async () => {
      const refusal = async (licence: object) => {
        prisma.license.findUnique.mockResolvedValue(licence);
        const error: unknown = await register().catch((e: unknown) => e);
        expect(error).toBeInstanceOf(ConflictException);
        const conflict = error as ConflictException;
        return { status: conflict.getStatus(), body: conflict.getResponse() };
      };
      const warn = warnSpy();

      const linked = await refusal({ ...validLicense, userId: "other-user" });
      const released = await refusal({
        ...validLicense,
        releasedAt: new Date("2026-11-01T10:00:00Z"),
      });

      expect(released).toEqual(linked);
      expect(linked.status).toBe(409);
      expect(linked.body).toMatchObject({
        message: LICENCE_NOT_CLAIMABLE_MESSAGE,
      });
      // The reason is only logged, by licence id, never by number (#529).
      expect(warn).toHaveBeenNthCalledWith(
        1,
        { licenceId: "lic-1", reason: "linked" },
        expect.any(String),
      );
      expect(warn).toHaveBeenNthCalledWith(
        2,
        { licenceId: "lic-1", reason: "released" },
        expect.any(String),
      );
      expect(JSON.stringify(warn.mock.calls)).not.toContain("FFD-2025-001");
    });

    it("answers 409 for a released licence even once expired, like a linked one", async () => {
      prisma.license.findUnique.mockResolvedValue({
        ...validLicense,
        validUntil: new Date("2020-01-01"),
        releasedAt: new Date("2026-11-01T10:00:00Z"),
      });

      await expect(register()).rejects.toThrow(
        new ConflictException(LICENCE_NOT_CLAIMABLE_MESSAGE),
      );
    });

    it("leaves the BETA_AUTO_LICENSE auto-creation unchanged (never held)", async () => {
      configure({
        RESULTS_PSEUDONYMISATION_KEY: KEY,
        BETA_AUTO_LICENSE: "true",
      });
      prisma.license.findUnique.mockResolvedValue(null);
      // Even a fingerprint on record does not block a number with no licence row.
      prisma.erasedResultIdentity.findUnique.mockResolvedValue({
        fingerprint: "f",
        createdAt: new Date(),
      });
      const tx = mockLinkTransaction();

      await register("20990101-beta-01");

      expect(prisma.erasedResultIdentity.findUnique).not.toHaveBeenCalled();
      expect(tx.license.create).toHaveBeenCalledTimes(1);
      expect(tx.license.updateMany).not.toHaveBeenCalled();
    });
  });

  describe("proof of the licence (#987)", () => {
    const MINOR_BIRTH = new Date(
      Date.UTC(new Date().getUTCFullYear() - 10, 2, 1),
    );
    let tx: {
      user: { create: jest.Mock };
      license: { create: jest.Mock; updateMany: jest.Mock };
      licenseClaim: { create: jest.Mock };
    };

    const numberBornOn = (date: Date) =>
      `${date.toISOString().slice(0, 10).replace(/-/g, "")}-abc-de01`;
    const register = (canProveLicence: boolean) =>
      authService.register(
        "new@example.com",
        "MonPass1!abc",
        validLicense.number,
        "Dupont",
        "Marie",
        { canProveLicence },
      );

    beforeEach(() => {
      configService.get.mockReturnValue(undefined);
      prisma.user.findUnique.mockResolvedValue(null);
      tx = {
        user: {
          create: jest.fn().mockResolvedValue({
            id: "user-new",
            email: "new@example.com",
            role: "LICENSEE",
            clubName: null,
            category: null,
          }),
        },
        license: { create: jest.fn(), updateMany: jest.fn() },
        licenseClaim: { create: jest.fn().mockResolvedValue({ id: "c1" }) },
      };
      prisma.$transaction.mockImplementation(
        async (fn: (t: unknown) => Promise<unknown>) => fn(tx),
      );
    });

    const expectUnproven = () => {
      expect(tx.license.create).not.toHaveBeenCalled();
      expect(tx.license.updateMany).not.toHaveBeenCalled();
      expect(tx.licenseClaim.create).toHaveBeenCalledWith({
        data: { userId: "user-new", licenseNumber: validLicense.number },
        select: { id: true },
      });
      // Nothing the licence says is granted before the proof.
      expect(tx.user.create.mock.calls[0][0].data).toMatchObject({
        clubName: null,
        category: null,
        birthDate: null,
      });
    };

    it.each([true, false])(
      "opens the account without linking a free licence (canProveLicence: %s)",
      async (canProve) => {
        prisma.license.findUnique.mockResolvedValue(validLicense);

        const result = await register(canProve);

        expectUnproven();
        expect(result.user.licenseNumber).toBeUndefined();
        expect(result.access_token).toBe("jwt-tok");
      },
    );

    it.each([
      ["linked to another account", { userId: "other-user" }],
      ["released by a deleted account", { releasedAt: new Date() }],
    ])("opens the account when the licence is %s", async (_, state) => {
      prisma.license.findUnique.mockResolvedValue({
        ...validLicense,
        ...state,
      });

      await register(true);

      expectUnproven();
    });

    it("never links a taken licence on staging either", async () => {
      configService.get.mockImplementation((key: string) =>
        key === "BETA_AUTO_LICENSE" ? "true" : undefined,
      );
      prisma.license.findUnique.mockResolvedValue({
        ...validLicense,
        userId: "other-user",
      });

      await register(true);

      expectUnproven();
    });

    it("keeps the birth date of a minor before the proof: it protects the account", async () => {
      prisma.license.findUnique.mockResolvedValue({
        ...validLicense,
        number: numberBornOn(MINOR_BIRTH),
      });

      await register(true);

      expect(tx.user.create.mock.calls[0][0].data.birthDate).toEqual(
        MINOR_BIRTH,
      );
    });

    it("leaves an adult's birth date unknown before the proof", async () => {
      prisma.license.findUnique.mockResolvedValue({
        ...validLicense,
        number: numberBornOn(new Date("1990-01-01T00:00:00Z")),
      });

      await register(true);

      expect(tx.user.create.mock.calls[0][0].data.birthDate).toBeNull();
    });
  });
});

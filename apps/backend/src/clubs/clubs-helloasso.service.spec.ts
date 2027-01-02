// apps/backend/src/clubs/clubs-helloasso.service.spec.ts
import {
  BadRequestException,
  ConflictException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { randomBytes } from "crypto";
import { ClubRegistrationMode, PrismaClient, UserRole } from "@prisma/client";
import { DeepMockProxy, mockDeep } from "jest-mock-extended";
import {
  decryptSecret,
  encryptSecret,
  isEncryptedSecret,
} from "../common/crypto/secret-cipher";
import { SecretCipherService } from "../common/crypto/secret-cipher.service";
import { clubHelloAssoSecretContext } from "../common/crypto/secret-contexts";
import { HelloAssoService } from "../payment/hello-asso.service";
import { PrismaService } from "../prisma/prisma.service";
import {
  clubHelloAssoStatusSelect,
  clubIdNameSelect,
} from "../utils/prisma-selects";
import {
  CLUB_ACCOUNT_WITHOUT_CLUB_MESSAGE,
  ClubsService,
} from "./clubs.service";
import {
  ClubsHelloAssoService,
  DISCONNECT_PAYMENTS_IN_PROGRESS_MESSAGE,
  DISCONNECT_REFUNDS_OWED_MESSAGE,
  HELLOASSO_UNREACHABLE_MESSAGE,
} from "./clubs-helloasso.service";

type MockPrisma = DeepMockProxy<PrismaClient>;

/** ConfigService stub exposing only the encryption keys (#389). */
const cipherWith = (keys: Record<string, string | undefined> = {}) =>
  new SecretCipherService({
    get: (name: string) => keys[name],
  } as unknown as ConfigService);

// Helper factories
const makeUser = (overrides: Record<string, unknown> = {}) => ({
  id: "user-1",
  role: UserRole.CLUB,
  clubId: "club-1",
  clubName: null,
  firstName: "Alice",
  lastName: "Martin",
  birthDate: new Date("1990-01-01"),
  ageGroup: null,
  category: null,
  competitionLevel: null,
  passportLevelLatin: null,
  passportLevelStandard: null,
  email: "alice@example.com",
  ...overrides,
});

const makeClub = (overrides: Record<string, unknown> = {}) => ({
  id: "club-1",
  name: "Test Club",
  helloAssoClientId: null,
  helloAssoClientSecret: null,
  helloAssoOrgSlug: null,
  registrationMode: ClubRegistrationMode.MEMBERS_AUTO_CONFIRM,
  ...overrides,
});

describe("ClubsHelloAssoService", () => {
  let service: ClubsHelloAssoService;
  let prisma: MockPrisma;
  // The real club resolution (#743), on the mocked Prisma client.
  let clubsService: ClubsService;

  const helloAsso = {
    listOrganizationSlugs: jest.fn(),
    organizationExists: jest.fn(),
    registerNotificationUrl: jest.fn(),
    removeNotificationUrl: jest.fn(),
  };
  const config = {
    get: (name: string) =>
      name === "APP_URL" ? "https://api.example.com/" : undefined,
  } as unknown as ConfigService;

  beforeEach(async () => {
    helloAsso.listOrganizationSlugs.mockReset().mockResolvedValue(["slug"]);
    helloAsso.organizationExists.mockReset().mockResolvedValue(true);
    helloAsso.registerNotificationUrl.mockReset().mockResolvedValue(true);
    helloAsso.removeNotificationUrl.mockReset().mockResolvedValue(true);
    prisma = mockDeep<PrismaClient>();
    clubsService = new ClubsService(prisma as unknown as PrismaService);

    const module = await Test.createTestingModule({
      providers: [
        ClubsHelloAssoService,
        { provide: PrismaService, useValue: prisma },
        { provide: ClubsService, useValue: clubsService },
        // No key configured: plaintext mode, as on an environment without it.
        { provide: SecretCipherService, useValue: cipherWith() },
        { provide: HelloAssoService, useValue: helloAsso },
        { provide: ConfigService, useValue: config },
      ],
    }).compile();

    service = module.get<ClubsHelloAssoService>(ClubsHelloAssoService);
    jest.clearAllMocks();
  });

  // ----------------------------------------------------------------
  // getMyClubHelloAssoStatus
  // ----------------------------------------------------------------
  describe("getMyClubHelloAssoStatus", () => {
    it("throws BadRequestException when user role is not CLUB", async () => {
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ role: UserRole.LICENSEE }) as never,
      );
      await expect(service.getMyClubHelloAssoStatus("user-1")).rejects.toThrow(
        BadRequestException,
      );
    });

    it("accepts a licensee whose CLUB role is an extra role", async () => {
      prisma.user.findUnique.mockResolvedValue(
        makeUser({
          role: UserRole.LICENSEE,
          extraRoles: [UserRole.CLUB],
          club: { disabledAt: null },
        }) as never,
      );
      prisma.club.findUnique.mockResolvedValue(makeClub() as never);
      const result = await service.getMyClubHelloAssoStatus("user-1");
      expect(result.helloAssoConnected).toBe(false);
    });

    it("refuses an extra CLUB role while the club is disabled", async () => {
      prisma.user.findUnique.mockResolvedValue(
        makeUser({
          role: UserRole.LICENSEE,
          extraRoles: [UserRole.CLUB],
          club: { disabledAt: new Date() },
        }) as never,
      );
      await expect(service.getMyClubHelloAssoStatus("user-1")).rejects.toThrow(
        BadRequestException,
      );
    });

    it("returns helloAssoConnected: true when all 3 credentials are set", async () => {
      prisma.user.findUnique.mockResolvedValue(makeUser() as never);
      prisma.club.findUnique.mockResolvedValue(
        makeClub({
          helloAssoClientId: "id",
          helloAssoClientSecret: "secret",
          helloAssoOrgSlug: "my-org",
        }) as never,
      );
      const result = await service.getMyClubHelloAssoStatus("user-1");
      expect(result.helloAssoConnected).toBe(true);
      expect(result.organizationSlug).toBe("my-org");
    });

    it("returns helloAssoConnected: false when credentials are missing", async () => {
      prisma.user.findUnique.mockResolvedValue(makeUser() as never);
      prisma.club.findUnique.mockResolvedValue(makeClub() as never);
      const result = await service.getMyClubHelloAssoStatus("user-1");
      expect(result.helloAssoConnected).toBe(false);
      expect(result.organizationSlug).toBeNull();
    });
  });

  // ----------------------------------------------------------------
  // getMyClubHelloAssoStatus — additional branches
  // ----------------------------------------------------------------
  describe("getMyClubHelloAssoStatus — additional", () => {
    it("throws NotFoundException when user not found", async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      await expect(service.getMyClubHelloAssoStatus("missing")).rejects.toThrow(
        NotFoundException,
      );
    });

    it("throws BadRequestException when organizer has no club", async () => {
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ clubId: null, clubName: null }) as never,
      );
      await expect(service.getMyClubHelloAssoStatus("user-1")).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  // ----------------------------------------------------------------
  // Legacy CLUB accounts without clubId (#743)
  // ----------------------------------------------------------------
  describe("legacy CLUB account without clubId (#743)", () => {
    const DTO = {
      clientId: "id",
      clientSecret: "s",
      organizationSlug: "slug",
    };
    const legacy = () =>
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ clubId: null, clubName: "Test Club" }) as never,
      );
    const actions = {
      status: () => service.getMyClubHelloAssoStatus("user-1"),
      mode: () =>
        service.setRegistrationMode("user-1", ClubRegistrationMode.CLUB_ONLY),
      connect: () => service.connectHelloAsso("user-1", DTO),
      disconnect: () => service.disconnectHelloAsso("user-1"),
    };
    const expectNoClubTouched = () => {
      expect(prisma.club.create).not.toHaveBeenCalled();
      expect(prisma.club.update).not.toHaveBeenCalled();
      expect(prisma.club.findUnique).not.toHaveBeenCalled();
    };

    it.each(Object.entries(actions))(
      "%s: refuses, whatever club name the account carries (#625)",
      async (_name, run) => {
        legacy();
        await expect(run()).rejects.toThrow(
          new BadRequestException(CLUB_ACCOUNT_WITHOUT_CLUB_MESSAGE),
        );
        expectNoClubTouched();
      },
    );
  });

  // ----------------------------------------------------------------
  // setRegistrationMode
  // ----------------------------------------------------------------
  describe("setRegistrationMode", () => {
    it("throws NotFoundException when user not found", async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      await expect(
        service.setRegistrationMode("missing", ClubRegistrationMode.CLUB_ONLY),
      ).rejects.toThrow(NotFoundException);
    });

    it("throws BadRequestException when user role is not CLUB", async () => {
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ role: UserRole.LICENSEE }) as never,
      );
      await expect(
        service.setRegistrationMode("user-1", ClubRegistrationMode.CLUB_ONLY),
      ).rejects.toThrow(BadRequestException);
    });

    it("throws BadRequestException when organizer has no club", async () => {
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ clubId: null, clubName: null }) as never,
      );
      await expect(
        service.setRegistrationMode("user-1", ClubRegistrationMode.CLUB_ONLY),
      ).rejects.toThrow(BadRequestException);
    });

    it("updates registration mode successfully", async () => {
      prisma.user.findUnique.mockResolvedValue(makeUser() as never);
      prisma.club.findUnique.mockResolvedValue(makeClub() as never);
      prisma.club.update.mockResolvedValue(
        makeClub({ registrationMode: ClubRegistrationMode.CLUB_ONLY }) as never,
      );
      const result = await service.setRegistrationMode(
        "user-1",
        ClubRegistrationMode.CLUB_ONLY,
      );
      expect(result.registrationMode).toBe(ClubRegistrationMode.CLUB_ONLY);
    });
  });

  // ----------------------------------------------------------------
  // connectHelloAsso
  // ----------------------------------------------------------------
  describe("connectHelloAsso", () => {
    it("throws NotFoundException when user not found", async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      await expect(
        service.connectHelloAsso("missing", {
          clientId: "id",
          clientSecret: "s",
          organizationSlug: "slug",
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it("throws BadRequestException when user role is not CLUB", async () => {
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ role: UserRole.LICENSEE }) as never,
      );
      await expect(
        service.connectHelloAsso("user-1", {
          clientId: "id",
          clientSecret: "s",
          organizationSlug: "slug",
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it("throws BadRequestException when organizer has no club", async () => {
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ clubId: null, clubName: null }) as never,
      );
      await expect(
        service.connectHelloAsso("user-1", {
          clientId: "id",
          clientSecret: "s",
          organizationSlug: "slug",
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it("connects HelloAsso successfully", async () => {
      prisma.user.findUnique.mockResolvedValue(makeUser() as never);
      prisma.club.findUnique.mockResolvedValue(makeClub() as never);
      prisma.club.update.mockResolvedValue(
        makeClub({
          helloAssoClientId: "id",
          helloAssoClientSecret: "s",
          helloAssoOrgSlug: "slug",
        }) as never,
      );
      const result = await service.connectHelloAsso("user-1", {
        clientId: "id",
        clientSecret: "s",
        organizationSlug: "slug",
      });
      expect(result.helloAssoConnected).toBe(true);
    });

    describe("simple link (#1582)", () => {
      const KEY = { clientId: " id ", clientSecret: " s " };
      const axiosError = (status?: number) =>
        Object.assign(new Error("axios"), {
          isAxiosError: true,
          response: status === undefined ? undefined : { status },
        });
      const connect = (organizationSlug?: string) =>
        service.connectHelloAsso("user-1", { ...KEY, organizationSlug });

      beforeEach(() => {
        prisma.user.findUnique.mockResolvedValue(makeUser() as never);
        prisma.club.findUnique.mockResolvedValue(makeClub() as never);
      });

      const expectStoredSlug = (slug: string) =>
        expect(prisma.club.update).toHaveBeenCalledWith({
          where: { id: "club-1" },
          data: {
            helloAssoClientId: "id",
            helloAssoClientSecret: "s",
            helloAssoOrgSlug: slug,
          },
        });

      it("reads the organisation from HelloAsso and registers our address", async () => {
        await expect(connect()).resolves.toEqual({
          clubName: "Test Club",
          helloAssoConnected: true,
          organizationSlug: "slug",
          notificationUrlToRegister: null,
        });
        expect(helloAsso.listOrganizationSlugs).toHaveBeenCalledWith("id", "s");
        expectStoredSlug("slug");
        expect(helloAsso.registerNotificationUrl).toHaveBeenCalledWith(
          { clientId: "id", clientSecret: "s", organizationSlug: "slug" },
          "https://api.example.com/api/v1/payment/webhook/helloasso",
        );
      });

      it("trusts HelloAsso over the name sent by an installed app", async () => {
        await connect("typo");
        expectStoredSlug("slug");
      });

      it("gives the address to enter by hand when HelloAsso refuses it", async () => {
        helloAsso.registerNotificationUrl.mockResolvedValue(false);
        await expect(connect()).resolves.toMatchObject({
          helloAssoConnected: true,
          notificationUrlToRegister:
            "https://api.example.com/api/v1/payment/webhook/helloasso",
        });
      });

      it.each([
        ["HelloAsso tells nothing", []],
        ["the key opens several organisations", ["club-a", "club-b"]],
      ])("asks for the organisation when %s", async (_case, slugs) => {
        helloAsso.listOrganizationSlugs.mockResolvedValue(slugs);
        await expect(connect()).rejects.toMatchObject({
          code: "HELLOASSO_ORGANIZATION_REQUIRED",
        });
        expect(prisma.club.update).not.toHaveBeenCalled();

        await connect("club-b");
        expectStoredSlug("club-b");
      });

      it("refuses a typed organisation the key does not open", async () => {
        helloAsso.listOrganizationSlugs.mockResolvedValue(["club-a", "club-b"]);
        await expect(connect("club-c")).rejects.toMatchObject({
          code: "HELLOASSO_ORGANIZATION_REQUIRED",
        });
        expect(prisma.club.update).not.toHaveBeenCalled();
      });

      it("refuses a typed organisation HelloAsso does not know", async () => {
        helloAsso.listOrganizationSlugs.mockResolvedValue([]);
        helloAsso.organizationExists.mockResolvedValue(false);
        await expect(connect("typo")).rejects.toMatchObject({
          code: "HELLOASSO_ORGANIZATION_REQUIRED",
        });
        helloAsso.organizationExists.mockRejectedValue(axiosError(500));
        await expect(connect("club-a")).rejects.toThrow(
          new ServiceUnavailableException(HELLOASSO_UNREACHABLE_MESSAGE),
        );
        expect(prisma.club.update).not.toHaveBeenCalled();
      });

      describe("when an account is already linked", () => {
        const linkedTo = (helloAssoOrgSlug: string) =>
          prisma.club.findUnique.mockResolvedValue(
            makeClub({
              helloAssoClientId: "old-id",
              helloAssoClientSecret: "old-s",
              helloAssoOrgSlug,
            }) as never,
          );

        it("accepts a new key of the same association during a payment", async () => {
          linkedTo("slug");
          prisma.seatBooking.count.mockResolvedValue(1);
          await connect();
          expectStoredSlug("slug");
          expect(helloAsso.removeNotificationUrl).not.toHaveBeenCalled();
        });

        it("refuses another association while payments depend on the current one", async () => {
          linkedTo("old");
          prisma.seatBooking.count.mockResolvedValue(1);
          await expect(connect()).rejects.toThrow(ConflictException);
          expect(prisma.club.update).not.toHaveBeenCalled();
        });

        it("otherwise switches, and stops the old account's notifications", async () => {
          linkedTo("old");
          prisma.seatBooking.count.mockResolvedValue(0);
          prisma.club.count.mockResolvedValue(0);
          await connect();
          expectStoredSlug("slug");
          expect(helloAsso.removeNotificationUrl).toHaveBeenCalledWith({
            clientId: "old-id",
            clientSecret: "old-s",
            organizationSlug: "old",
          });
        });
      });

      it.each([400, 401])(
        "stores nothing when HelloAsso rejects the key (%d)",
        async (status) => {
          helloAsso.listOrganizationSlugs.mockRejectedValue(axiosError(status));
          await expect(connect("slug")).rejects.toMatchObject({
            code: "HELLOASSO_KEY_REJECTED",
          });
          expect(prisma.club.update).not.toHaveBeenCalled();
        },
      );

      it.each([500, undefined])(
        "stores nothing when HelloAsso is down (%s)",
        async (status) => {
          helloAsso.listOrganizationSlugs.mockRejectedValue(axiosError(status));
          await expect(connect("slug")).rejects.toThrow(
            new ServiceUnavailableException(HELLOASSO_UNREACHABLE_MESSAGE),
          );
          expect(prisma.club.update).not.toHaveBeenCalled();
        },
      );
    });
  });

  describe("disconnectHelloAsso (#1563)", () => {
    const counts = (refundsOwed: number, paymentsInProgress: number) => {
      prisma.user.findUnique.mockResolvedValue(makeUser() as never);
      prisma.seatBooking.count
        .mockResolvedValueOnce(refundsOwed)
        .mockResolvedValueOnce(paymentsInProgress);
    };

    it("erases the three credentials of the club", async () => {
      counts(0, 0);
      prisma.club.update.mockResolvedValue(makeClub() as never);
      await expect(service.disconnectHelloAsso("user-1")).resolves.toEqual({
        clubName: "Test Club",
        helloAssoConnected: false,
      });
      expect(prisma.club.update).toHaveBeenCalledWith({
        where: { id: "club-1" },
        data: {
          helloAssoClientId: null,
          helloAssoClientSecret: null,
          helloAssoOrgSlug: null,
        },
        select: clubIdNameSelect,
      });
    });

    describe("notifications (#1582)", () => {
      beforeEach(() => {
        counts(0, 0);
        prisma.club.findUnique.mockResolvedValue(
          makeClub({
            helloAssoClientId: "id",
            helloAssoClientSecret: "s",
            helloAssoOrgSlug: "slug",
          }) as never,
        );
        prisma.club.update.mockResolvedValue(makeClub() as never);
      });

      it("stops them on HelloAsso", async () => {
        prisma.club.count.mockResolvedValue(0);
        await service.disconnectHelloAsso("user-1");
        expect(helloAsso.removeNotificationUrl).toHaveBeenCalledWith({
          clientId: "id",
          clientSecret: "s",
          organizationSlug: "slug",
        });
      });

      it("keeps them while another club sells on the same account", async () => {
        prisma.club.count.mockResolvedValue(1);
        await service.disconnectHelloAsso("user-1");
        expect(helloAsso.removeNotificationUrl).not.toHaveBeenCalled();
      });
    });

    it.each([
      ["a refund is owed", 1, 0, DISCONNECT_REFUNDS_OWED_MESSAGE],
      ["a seat is being paid", 0, 1, DISCONNECT_PAYMENTS_IN_PROGRESS_MESSAGE],
    ])("refuses while %s", async (_case, refunds, payments, message) => {
      counts(refunds, payments);
      await expect(service.disconnectHelloAsso("user-1")).rejects.toThrow(
        new ConflictException(message),
      );
      expect(prisma.club.update).not.toHaveBeenCalled();
    });
  });

  // ----------------------------------------------------------------
  // getHelloAssoCredentialsForCompetition
  // ----------------------------------------------------------------
  describe("getHelloAssoCredentialsForCompetition", () => {
    it("returns null when competition not found", async () => {
      prisma.competition.findUnique.mockResolvedValue(null);
      const result =
        await service.getHelloAssoCredentialsForCompetition("comp-1");
      expect(result).toBeNull();
    });

    it("returns null when competition has no organizer", async () => {
      prisma.competition.findUnique.mockResolvedValue({
        organizer: null,
      } as never);
      const result =
        await service.getHelloAssoCredentialsForCompetition("comp-1");
      expect(result).toBeNull();
    });

    it("returns null when club credentials are incomplete", async () => {
      prisma.competition.findUnique.mockResolvedValue({
        organizer: "Test Club",
        organizerClubId: "club-1",
      } as never);
      prisma.club.findUnique.mockResolvedValue(makeClub() as never);
      const result =
        await service.getHelloAssoCredentialsForCompetition("comp-1");
      expect(result).toBeNull();
    });

    it("returns null when the linked club no longer exists", async () => {
      prisma.competition.findUnique.mockResolvedValue({
        organizer: "Test Club",
        organizerClubId: "club-gone",
      } as never);
      prisma.club.findUnique.mockResolvedValue(null);
      await expect(
        service.getHelloAssoCredentialsForCompetition("comp-1"),
      ).resolves.toBeNull();
    });

    const connectedClub = makeClub({
      helloAssoClientId: "id",
      helloAssoClientSecret: "s",
      helloAssoOrgSlug: "slug",
    });

    it("returns credentials of the linked club, by id, whatever the label (#408)", async () => {
      // Label left stale by a rename: the link still finds the club.
      prisma.competition.findUnique.mockResolvedValue({
        organizer: "Old Club Name",
        organizerClubId: "club-1",
      } as never);
      prisma.club.findUnique.mockResolvedValue(connectedClub as never);
      const result =
        await service.getHelloAssoCredentialsForCompetition("comp-1");
      expect(result).toEqual({
        clientId: "id",
        clientSecret: "s",
        organizationSlug: "slug",
      });
      expect(prisma.club.findUnique).toHaveBeenCalledWith({
        where: { id: "club-1" },
        select: expect.any(Object),
      });
      expect(prisma.club.findMany).not.toHaveBeenCalled();
    });

    it("never resolves an unlinked competition by its label (#625)", async () => {
      prisma.competition.findUnique.mockResolvedValue({
        organizerClubId: null,
      } as never);
      await expect(
        service.getHelloAssoCredentialsForCompetition("comp-1"),
      ).resolves.toBeNull();
      expect(prisma.club.findMany).not.toHaveBeenCalled();
      expect(prisma.club.findUnique).not.toHaveBeenCalled();
    });
  });

  // ----------------------------------------------------------------
  // Encryption at rest of the HelloAsso secret (#389)
  // ----------------------------------------------------------------
  describe("HelloAsso secret encryption at rest (#389)", () => {
    const key = randomBytes(32);
    const previousKey = randomBytes(32);
    const SECRET = "club-helloasso-secret";
    const CLUB_CTX = clubHelloAssoSecretContext("club-1");
    let encrypting: ClubsHelloAssoService;

    const mockCompetitionClub = (storedSecret: string) => {
      prisma.competition.findUnique.mockResolvedValue({
        organizer: "Test Club",
        organizerClubId: "club-1",
      } as never);
      prisma.club.findUnique.mockResolvedValue({
        id: "club-1",
        helloAssoClientId: "id",
        helloAssoClientSecret: storedSecret,
        helloAssoOrgSlug: "slug",
      } as never);
    };

    beforeEach(() => {
      encrypting = new ClubsHelloAssoService(
        prisma as unknown as PrismaService,
        clubsService,
        cipherWith({
          SECRETS_ENCRYPTION_KEY: key.toString("base64"),
          SECRETS_ENCRYPTION_KEY_PREVIOUS: previousKey.toString("base64"),
        }),
        helloAsso as unknown as HelloAssoService,
        config,
      );
      prisma.club.updateMany.mockResolvedValue({ count: 1 });
    });

    it("writes the secret encrypted when a key is configured", async () => {
      prisma.user.findUnique.mockResolvedValue(makeUser() as never);
      prisma.club.findUnique.mockResolvedValue(makeClub() as never);

      await encrypting.connectHelloAsso("user-1", {
        clientId: "id",
        clientSecret: SECRET,
        organizationSlug: "slug",
      });

      const stored = prisma.club.update.mock.calls[0][0].data
        .helloAssoClientSecret as string;
      expect(stored).not.toContain(SECRET);
      expect(isEncryptedSecret(stored)).toBe(true);
    });

    it("writes the secret in plaintext when no key is configured", async () => {
      prisma.user.findUnique.mockResolvedValue(makeUser() as never);
      prisma.club.findUnique.mockResolvedValue(makeClub() as never);

      await service.connectHelloAsso("user-1", {
        clientId: "id",
        clientSecret: SECRET,
        organizationSlug: "slug",
      });

      expect(
        prisma.club.update.mock.calls[0][0].data.helloAssoClientSecret,
      ).toBe(SECRET);
    });

    it("decrypts an encrypted secret without rewriting it", async () => {
      mockCompetitionClub(encryptSecret(SECRET, key, CLUB_CTX));

      const result =
        await encrypting.getHelloAssoCredentialsForCompetition("comp-1");

      expect(result).toEqual({
        clientId: "id",
        clientSecret: SECRET,
        organizationSlug: "slug",
      });
      expect(prisma.club.updateMany).not.toHaveBeenCalled();
    });

    it("reads a legacy plaintext secret and lazily re-encrypts it", async () => {
      mockCompetitionClub(SECRET);

      const result =
        await encrypting.getHelloAssoCredentialsForCompetition("comp-1");

      expect(result?.clientSecret).toBe(SECRET);
      expect(prisma.club.updateMany).toHaveBeenCalledTimes(1);
      const args = prisma.club.updateMany.mock.calls[0][0];
      // Compare-and-set on the legacy value: a concurrent reconnect wins.
      expect(args.where).toEqual({
        id: "club-1",
        helloAssoClientSecret: SECRET,
      });
      const rewritten = args.data.helloAssoClientSecret as string;
      expect(isEncryptedSecret(rewritten)).toBe(true);
      expect(rewritten).not.toContain(SECRET);
    });

    it("re-encrypts a secret encrypted with the previous key (rotation)", async () => {
      const oldValue = encryptSecret(SECRET, previousKey, CLUB_CTX);
      mockCompetitionClub(oldValue);

      const result =
        await encrypting.getHelloAssoCredentialsForCompetition("comp-1");

      expect(result?.clientSecret).toBe(SECRET);
      const args = prisma.club.updateMany.mock.calls[0][0];
      expect(args.where).toEqual({
        id: "club-1",
        helloAssoClientSecret: oldValue,
      });
      expect(args.data.helloAssoClientSecret).not.toBe(oldValue);
    });

    it("still returns the credentials when the lazy re-encryption fails", async () => {
      mockCompetitionClub(SECRET);
      prisma.club.updateMany.mockRejectedValue(
        new Error(`query failed with ${SECRET}`),
      );
      const warn = jest
        .spyOn(Logger.prototype, "warn")
        .mockImplementation(() => undefined);

      const result =
        await encrypting.getHelloAssoCredentialsForCompetition("comp-1");

      expect(result?.clientSecret).toBe(SECRET);
      expect(warn).toHaveBeenCalledTimes(1);
      // The Prisma error message may echo the query: never logged.
      expect(JSON.stringify(warn.mock.calls)).not.toContain(SECRET);
      warn.mockRestore();
    });

    it("keeps a legacy plaintext secret readable and untouched without a key", async () => {
      mockCompetitionClub(SECRET);

      const result =
        await service.getHelloAssoCredentialsForCompetition("comp-1");

      expect(result?.clientSecret).toBe(SECRET);
      expect(prisma.club.updateMany).not.toHaveBeenCalled();
    });

    it("treats the club as not connected when the secret cannot be decrypted", async () => {
      const stored = encryptSecret(SECRET, randomBytes(32), CLUB_CTX);
      mockCompetitionClub(stored);
      const error = jest
        .spyOn(Logger.prototype, "error")
        .mockImplementation(() => undefined);

      const result =
        await encrypting.getHelloAssoCredentialsForCompetition("comp-1");

      expect(result).toBeNull();
      expect(JSON.stringify(error.mock.calls)).not.toContain(stored);
      expect(JSON.stringify(error.mock.calls)).not.toContain(SECRET);
      error.mockRestore();
    });

    it("treats an encrypted secret as unreadable when the key is missing", async () => {
      mockCompetitionClub(encryptSecret(SECRET, key, CLUB_CTX));
      const error = jest
        .spyOn(Logger.prototype, "error")
        .mockImplementation(() => undefined);

      const result =
        await service.getHelloAssoCredentialsForCompetition("comp-1");

      expect(result).toBeNull();
      expect(error).toHaveBeenCalledTimes(1);
      error.mockRestore();
    });

    it("rejects a ciphertext copied from another club (AAD context)", async () => {
      mockCompetitionClub(
        encryptSecret(SECRET, key, clubHelloAssoSecretContext("club-2")),
      );
      const error = jest
        .spyOn(Logger.prototype, "error")
        .mockImplementation(() => undefined);

      const result =
        await encrypting.getHelloAssoCredentialsForCompetition("comp-1");

      expect(result).toBeNull();
      expect(prisma.club.updateMany).not.toHaveBeenCalled();
      error.mockRestore();
    });

    it("encrypts on connect with the club's own context", async () => {
      prisma.user.findUnique.mockResolvedValue(makeUser() as never);
      prisma.club.findUnique.mockResolvedValue(makeClub() as never);

      await encrypting.connectHelloAsso("user-1", {
        clientId: "id",
        clientSecret: SECRET,
        organizationSlug: "slug",
      });

      const stored = prisma.club.update.mock.calls[0][0].data
        .helloAssoClientSecret as string;
      expect(decryptSecret(stored, key, CLUB_CTX)).toBe(SECRET);
      expect(() =>
        decryptSecret(stored, key, clubHelloAssoSecretContext("club-2")),
      ).toThrow();
      // Only id + name are loaded to connect: never the stored credentials.
      expect(prisma.club.findUnique.mock.calls[0][0].select).toEqual(
        clubIdNameSelect,
      );
    });

    it("re-encrypts lazily with the club context", async () => {
      mockCompetitionClub(SECRET);

      await encrypting.getHelloAssoCredentialsForCompetition("comp-1");

      const rewritten = prisma.club.updateMany.mock.calls[0][0].data
        .helloAssoClientSecret as string;
      expect(decryptSecret(rewritten, key, CLUB_CTX)).toBe(SECRET);
    });

    it("never returns the secret in the club HelloAsso status", async () => {
      prisma.user.findUnique.mockResolvedValue(makeUser() as never);
      prisma.club.findUnique.mockResolvedValue(
        makeClub({
          helloAssoClientId: "id",
          helloAssoClientSecret: encryptSecret(SECRET, key, CLUB_CTX),
          helloAssoOrgSlug: "slug",
        }) as never,
      );

      const status = await encrypting.getMyClubHelloAssoStatus("user-1");

      expect(prisma.club.findUnique.mock.calls[0][0].select).toEqual(
        clubHelloAssoStatusSelect,
      );
      expect(status.helloAssoConnected).toBe(true);
      expect(Object.keys(status)).not.toContain("helloAssoClientSecret");
      expect(JSON.stringify(status)).not.toContain(SECRET);
      expect(JSON.stringify(status)).not.toContain("v1:");
    });
  });

  // ----------------------------------------------------------------
  // getRegistrationModeForUser
  // ----------------------------------------------------------------
  describe("getRegistrationModeForUser", () => {
    it("returns MEMBERS_AUTO_CONFIRM when user not found", async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      const result = await service.getRegistrationModeForUser("missing");
      expect(result).toBe(ClubRegistrationMode.MEMBERS_AUTO_CONFIRM);
    });

    it("returns the club registrationMode when user has a club", async () => {
      prisma.user.findUnique.mockResolvedValue(makeUser() as never);
      prisma.club.findUnique.mockResolvedValue(
        makeClub({
          registrationMode: ClubRegistrationMode.CLUB_ONLY,
        }) as never,
      );
      const result = await service.getRegistrationModeForUser("user-1");
      expect(result).toBe(ClubRegistrationMode.CLUB_ONLY);
    });

    it("never reads a club's mode from a member's club name (#625)", async () => {
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ clubId: null, clubName: "Test Club" }) as never,
      );
      await expect(service.getRegistrationModeForUser("user-1")).resolves.toBe(
        ClubRegistrationMode.MEMBERS_AUTO_CONFIRM,
      );
      expect(prisma.club.findMany).not.toHaveBeenCalled();
      expect(prisma.club.findUnique).not.toHaveBeenCalled();
    });

    it("returns MEMBERS_AUTO_CONFIRM when user has no club info", async () => {
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ clubId: null, clubName: null }) as never,
      );
      const result = await service.getRegistrationModeForUser("user-1");
      expect(result).toBe(ClubRegistrationMode.MEMBERS_AUTO_CONFIRM);
    });
  });
});

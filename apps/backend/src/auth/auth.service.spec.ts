import {
  emailLookupFor,
  oneAccountPerAddress,
} from "../../test/mocks/email-lookup.mock";
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { Test, TestingModule } from "@nestjs/testing";
import { Prisma, UserRole } from "@prisma/client";
import * as bcrypt from "bcrypt";
import { PrismaService } from "../prisma/prisma.service";
import { AuthService } from "./auth.service";
import { AuthTokenService } from "./auth-token.service";

jest.mock("bcrypt", () => ({
  compare: jest.fn(),
  hash: jest.fn(),
  getRounds: jest.fn(),
}));

describe("AuthService", () => {
  let service: AuthService;
  let module: TestingModule;

  const mockPrismaService = {
    // E-mail lookup (#465): each address designates one account by default.
    $queryRaw: jest.fn(oneAccountPerAddress()),
    user: {
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    impersonationLog: {
      create: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
  };

  const mockJwtService = {
    sign: jest.fn(),
  };

  const mockAuthTokenService = {
    createRefreshToken: jest.fn(),
  };

  beforeEach(async () => {
    module = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: mockPrismaService },
        { provide: JwtService, useValue: mockJwtService },
        { provide: AuthTokenService, useValue: mockAuthTokenService },
        { provide: ConfigService, useValue: { get: jest.fn() } },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
    jest.clearAllMocks();
  });

  afterEach(async () => {
    await module.close();
  });

  it("should be defined", () => {
    expect(service).toBeDefined();
  });

  describe("validateUser", () => {
    it("should return user without password if validation succeeds", async () => {
      const mockUser = {
        id: "u1",
        email: "test@example.com",
        password: "hashedpassword",
        firstName: "Test",
      };

      mockPrismaService.user.findUnique.mockResolvedValue(mockUser);
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);

      const result = await service.validateUser("test@example.com", "password");
      expect(result).toEqual({
        id: "u1",
        email: "test@example.com",
        firstName: "Test",
        verifiedPasswordHashes: [expect.any(String)],
      });
    });

    it("should return null if user not found", async () => {
      mockPrismaService.user.findUnique.mockResolvedValue(null);
      const result = await service.validateUser(
        "notfound@example.com",
        "password",
      );
      expect(result).toBeNull();
    });

    it("should return null if password mismatch", async () => {
      const mockUser = {
        id: "u1",
        password: "hashedpassword",
      };
      mockPrismaService.user.findUnique.mockResolvedValue(mockUser);
      (bcrypt.compare as jest.Mock).mockResolvedValue(false);

      const result = await service.validateUser(
        "test@example.com",
        "wrongpassword",
      );
      expect(result).toBeNull();
    });

    it("should fallback to minimal query on P2021 schema error", async () => {
      const minimalUser = {
        id: "u1",
        email: "test@example.com",
        password: "hashed",
        firstName: "Test",
        lastName: "User",
        role: "LICENSEE",
        createdAt: new Date(),
        updatedAt: new Date(),
        ageGroup: null,
        category: null,
        clubName: null,
      };

      const prismaError = new Prisma.PrismaClientKnownRequestError(
        "Column does not exist",
        { code: "P2021", clientVersion: "7.0.0" },
      );

      // Lookup by email is a $queryRaw (#465); 1st findUnique: full select,
      // 2nd: minimal select.
      mockPrismaService.user.findUnique
        .mockRejectedValueOnce(prismaError)
        .mockResolvedValueOnce(minimalUser);

      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      (bcrypt.getRounds as jest.Mock).mockReturnValue(12);

      const result = await service.validateUser("test@example.com", "password");

      expect(result).not.toBeNull();
      expect(mockPrismaService.user.findUnique).toHaveBeenCalledTimes(2);
      expect(mockPrismaService.user.findUnique).toHaveBeenLastCalledWith(
        expect.objectContaining({ where: { id: "user-1" } }),
      );
    });

    it("should fallback on error message containing 'does not exist'", async () => {
      const prismaError = new Prisma.PrismaClientKnownRequestError(
        "The column `passportLevelLatin` does not exist in the table",
        { code: "P2022", clientVersion: "7.0.0" },
      );

      mockPrismaService.user.findUnique
        .mockRejectedValueOnce(prismaError)
        .mockResolvedValueOnce(null);

      const result = await service.validateUser("test@example.com", "password");

      expect(result).toBeNull();
      expect(mockPrismaService.user.findUnique).toHaveBeenCalledTimes(2);
    });

    it("should re-throw non-schema Prisma errors", async () => {
      const prismaError = new Prisma.PrismaClientKnownRequestError(
        "Connection refused",
        { code: "P1001", clientVersion: "7.0.0" },
      );

      mockPrismaService.user.findUnique.mockRejectedValue(prismaError);

      await expect(
        service.validateUser("test@example.com", "password"),
      ).rejects.toThrow("Connection refused");
      expect(mockPrismaService.user.findUnique).toHaveBeenCalledTimes(1);
    });

    it("should re-throw non-Prisma errors", async () => {
      mockPrismaService.user.findUnique.mockRejectedValue(
        new Error("Network timeout"),
      );

      await expect(
        service.validateUser("test@example.com", "password"),
      ).rejects.toThrow("Network timeout");
    });

    it("throws 403 with the federation message once the password is valid on a disabled account", async () => {
      mockPrismaService.user.findUnique.mockResolvedValue({
        id: "u1",
        email: "test@example.com",
        password: "hashedpassword",
        role: UserRole.LICENSEE,
        disabledAt: new Date("2026-10-07T10:00:00Z"),
        club: null,
      });
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);

      await expect(
        service.validateUser("test@example.com", "password"),
      ).rejects.toThrow(
        new ForbiddenException("Compte désactivé. Contactez la fédération."),
      );
    });

    it("throws 403 for a CLUB account whose club is disabled", async () => {
      mockPrismaService.user.findUnique.mockResolvedValue({
        id: "u1",
        email: "club@example.com",
        password: "hashedpassword",
        role: UserRole.CLUB,
        disabledAt: null,
        club: { disabledAt: new Date("2026-10-07T10:00:00Z") },
      });
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);

      await expect(
        service.validateUser("club@example.com", "password"),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it("does not reveal the status when the password is wrong", async () => {
      mockPrismaService.user.findUnique.mockResolvedValue({
        id: "u1",
        password: "hashedpassword",
        role: UserRole.LICENSEE,
        disabledAt: new Date(),
        club: null,
      });
      (bcrypt.compare as jest.Mock).mockResolvedValue(false);

      await expect(
        service.validateUser("test@example.com", "wrong"),
      ).resolves.toBeNull();
    });

    it("reads the account status and keeps the club status for login()", async () => {
      mockPrismaService.user.findUnique.mockResolvedValue({
        id: "u1",
        email: "test@example.com",
        password: "hashedpassword",
        role: UserRole.LICENSEE,
        disabledAt: null,
        club: { disabledAt: null },
      });
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      (bcrypt.getRounds as jest.Mock).mockReturnValue(12);

      const result = await service.validateUser("test@example.com", "pw");

      expect(mockPrismaService.user.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          select: expect.objectContaining({
            disabledAt: true,
            club: { select: { disabledAt: true } },
          }) as unknown,
        }),
      );
      expect(result).toHaveProperty("club", { disabledAt: null });
      expect(result).not.toHaveProperty("password");
    });
  });

  describe("validateUser — address casing (#465)", () => {
    const storedUser = {
      id: "u1",
      email: "testeur@exemple.fr",
      password: "hashedpassword",
      role: UserRole.LICENSEE,
      disabledAt: null,
      club: null,
    };

    beforeEach(() => {
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      (bcrypt.getRounds as jest.Mock).mockReturnValue(12);
    });

    it("logs in with an address typed with capitals and spaces", async () => {
      mockPrismaService.$queryRaw.mockResolvedValueOnce([
        { id: "u1", email: "testeur@exemple.fr" },
      ]);
      mockPrismaService.user.findUnique.mockResolvedValueOnce(storedUser);

      const result = await service.validateUser(
        " Testeur@Exemple.FR ",
        "password",
      );

      expect(result).toHaveProperty("id", "u1");
      expect(mockPrismaService.$queryRaw).toHaveBeenCalledWith(
        emailLookupFor("testeur@exemple.fr"),
      );
      expect(mockPrismaService.user.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: "u1" } }),
      );
    });

    it("logs into a legacy account stored with capitals", async () => {
      mockPrismaService.$queryRaw.mockResolvedValueOnce([
        { id: "u1", email: "Testeur@Exemple.fr" },
      ]);
      mockPrismaService.user.findUnique.mockResolvedValueOnce({
        ...storedUser,
        email: "Testeur@Exemple.fr",
      });

      const result = await service.validateUser(
        "testeur@exemple.fr",
        "password",
      );

      expect(result).toHaveProperty("id", "u1");
    });

    describe("two accounts differing only by case", () => {
      const twins = [
        { id: "a", email: "Dup@exemple.fr" },
        { id: "b", email: "dup@exemple.fr" },
      ];

      it.each([
        ["Dup@exemple.fr", "a"],
        [" dup@exemple.fr", "b"],
      ])(
        "checks the password of the account stored exactly as %p",
        async (typed, id) => {
          mockPrismaService.$queryRaw.mockResolvedValueOnce(twins);
          mockPrismaService.user.findUnique.mockResolvedValueOnce({
            ...storedUser,
            id,
          });

          await expect(
            service.validateUser(typed, "password"),
          ).resolves.toHaveProperty("id", id);
          expect(mockPrismaService.user.findUnique).toHaveBeenCalledWith(
            expect.objectContaining({ where: { id } }),
          );
        },
      );

      it("refuses (null, never a 403) when the typed casing is neither", async () => {
        mockPrismaService.$queryRaw.mockResolvedValueOnce(twins);

        await expect(
          service.validateUser("DUP@exemple.fr", "password"),
        ).resolves.toBeNull();
        expect(mockPrismaService.user.findUnique).not.toHaveBeenCalled();
        expect(bcrypt.compare).not.toHaveBeenCalled();
      });
    });
  });

  describe("validateUser -> login roles", () => {
    const loginViaValidate = async (disabledAt: Date | null) => {
      mockPrismaService.user.findUnique.mockResolvedValue({
        id: "u1",
        email: "test@example.com",
        password: "hashedpassword",
        firstName: "First",
        lastName: "Last",
        clubName: "Club",
        role: UserRole.LICENSEE,
        extraRoles: [UserRole.CLUB],
        disabledAt: null,
        club: { disabledAt },
      });
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      (bcrypt.getRounds as jest.Mock).mockReturnValue(12);
      mockJwtService.sign.mockReturnValue("jwt-token");
      mockAuthTokenService.createRefreshToken.mockResolvedValue({
        token: "refresh-token",
      });
      mockPrismaService.user.update.mockResolvedValue({});
      const user = await service.validateUser("test@example.com", "pw");
      return service.login(user as never);
    };

    it("drops an extra CLUB role when the club is disabled", async () => {
      const res = await loginViaValidate(new Date());
      expect(res.user.role).toBe(UserRole.LICENSEE);
      expect(res.user.roles).toEqual([UserRole.LICENSEE]);
      expect(res.user).not.toHaveProperty("club");
    });

    it("keeps an extra CLUB role when the club is active", async () => {
      const res = await loginViaValidate(null);
      expect(res.user.roles).toEqual([UserRole.LICENSEE, UserRole.CLUB]);
      expect(res.user).not.toHaveProperty("club");
    });
  });

  describe("login", () => {
    const rolesUser = {
      id: "u1",
      email: "test@example.com",
      clubName: "Club",
      firstName: "First",
      lastName: "Last",
      license: { number: "LIC123" },
    };

    it("returns the main role and every role", async () => {
      mockJwtService.sign.mockReturnValue("jwt-token");
      mockAuthTokenService.createRefreshToken.mockResolvedValue({
        token: "refresh-token",
      });
      mockPrismaService.user.update.mockResolvedValue({});

      const res = await service.login({
        ...rolesUser,
        role: UserRole.ADMIN,
        extraRoles: [UserRole.LICENSEE],
      } as never);

      expect(res.user.role).toBe(UserRole.ADMIN);
      expect(res.user.roles).toEqual([UserRole.ADMIN, UserRole.LICENSEE]);
    });

    it("returns roles = [role] for a single-role account (old apps unaffected)", async () => {
      mockJwtService.sign.mockReturnValue("jwt-token");
      mockAuthTokenService.createRefreshToken.mockResolvedValue({
        token: "refresh-token",
      });
      mockPrismaService.user.update.mockResolvedValue({});

      const res = await service.login({
        ...rolesUser,
        role: UserRole.LICENSEE,
        extraRoles: [],
      } as never);

      expect(res.user).toMatchObject({
        role: UserRole.LICENSEE,
        roles: [UserRole.LICENSEE],
      });
    });

    it("records lastLoginAt on successful login", async () => {
      const loginUser = {
        id: "u1",
        email: "test@example.com",
        role: UserRole.LICENSEE,
        clubName: "Club",
        firstName: "First",
        lastName: "Last",
        license: { number: "LIC123" },
      };
      mockJwtService.sign.mockReturnValue("jwt-token");
      mockAuthTokenService.createRefreshToken.mockResolvedValue({
        token: "refresh-token",
      });
      mockPrismaService.user.update.mockResolvedValue({});

      await service.login(loginUser as never);

      expect(mockPrismaService.user.update).toHaveBeenCalledWith({
        where: { id: "u1" },
        data: { lastLoginAt: expect.any(Date) as unknown },
        select: { id: true },
      });
    });

    it("should return access token, refresh token and user info", async () => {
      const mockUser = {
        id: "u1",
        email: "test@example.com",
        role: UserRole.LICENSEE,
        clubName: "Club",
        firstName: "First",
        lastName: "Last",
        license: { number: "LIC123" },
        password: "hashedpassword",
        createdAt: new Date(),
        updatedAt: new Date(),
        ageGroup: null,
        category: null,
        birthDate: null,
        nationalRanking: null,
      };

      mockJwtService.sign.mockReturnValue("jwt-token");
      mockAuthTokenService.createRefreshToken.mockResolvedValue({
        id: "token-id",
        token: "refresh-token",
        userId: "u1",
        expiresAt: new Date(),
        revoked: false,
        revokedAt: null,
      });

      const result = await service.login(mockUser as never);

      expect(result).toEqual({
        access_token: "jwt-token",
        refresh_token: "refresh-token",
        user: expect.objectContaining({
          id: "u1",
          email: "test@example.com",
          licenseNumber: "LIC123",
        }) as unknown,
      });
      expect(mockJwtService.sign).toHaveBeenCalledWith(
        expect.objectContaining({
          sub: "u1",
          email: "test@example.com",
        }),
        expect.objectContaining({
          expiresIn: expect.any(String),
        }),
      );
      expect(mockAuthTokenService.createRefreshToken).toHaveBeenCalledWith(
        "u1",
        undefined,
      );
    });

    it("records lastLoginAt only after the refresh token was created (#886)", async () => {
      mockAuthTokenService.createRefreshToken.mockRejectedValue(
        new UnauthorizedException("Invalid credentials"),
      );
      mockPrismaService.user.update.mockClear();

      await expect(
        service.login({
          id: "u1",
          email: "a@b.c",
          role: "LICENSEE",
          verifiedPasswordHashes: ["x"],
        } as never),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      expect(mockPrismaService.user.update).not.toHaveBeenCalled();
    });
  });

  it("validateUser reads the discipline of the stored rows (#1024)", async () => {
    mockPrismaService.user.findUnique.mockResolvedValue({
      id: "user-1",
      email: "test@example.com",
      password: "hashed-with-12-rounds",
      role: "LICENSEE",
      category: null,
      passportLevelLatin: null,
      passportLevelStandard: null,
      license: null,
      disciplines: [
        {
          passportLevel: "VERT",
          competitionLevel: null,
          primary: true,
          discipline: { code: "STANDARD" },
        },
      ],
    });
    (bcrypt.compare as jest.Mock).mockResolvedValue(true);
    (bcrypt.getRounds as jest.Mock).mockReturnValue(12);

    const result = await service.validateUser("test@example.com", "password");

    expect(result).toMatchObject({
      category: "Standard",
      passportLevelLatin: null,
      passportLevelStandard: "VERT",
    });
    expect(result).not.toHaveProperty("disciplines");
  });

  describe("validateUser — rehash bcrypt transparent", () => {
    it("should rehash password with 12 rounds when existing hash has fewer rounds", async () => {
      const mockUser = {
        id: "user-1",
        email: "test@example.com",
        password: "hashed-with-6-rounds",
        firstName: "Test",
        lastName: "User",
        role: "LICENSEE",
        createdAt: new Date(),
        updatedAt: new Date(),
        ageGroup: null,
        category: null,
        clubId: null,
        clubName: null,
        birthDate: null,
        nationalRanking: null,
        passportLevelLatin: null,
        passportLevelStandard: null,
        competitionLevel: null,
        license: null,
      };

      mockPrismaService.user.findUnique.mockResolvedValue(mockUser);
      mockPrismaService.user.updateMany = jest
        .fn()
        .mockResolvedValue({ count: 1 });

      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      (bcrypt.getRounds as jest.Mock).mockReturnValue(6);
      (bcrypt.hash as jest.Mock).mockResolvedValue("new-hash-12-rounds");

      const result = await service.validateUser("test@example.com", "password");

      expect(bcrypt.hash).toHaveBeenCalledWith("password", 12);
      // Conditional on the stored hash still being the verified one (#886):
      // a reset that committed meanwhile is never overwritten.
      expect(mockPrismaService.user.updateMany).toHaveBeenCalledWith({
        where: { id: "user-1", password: "hashed-with-6-rounds" },
        data: { password: "new-hash-12-rounds" },
      });
      // Both the old and the upgraded hash are accepted at login.
      expect(result?.verifiedPasswordHashes).toHaveLength(2);
    });

    it("should not throw when rehash DB update fails", async () => {
      const mockUser = {
        id: "user-1",
        email: "test@example.com",
        password: "hashed-with-6-rounds",
        firstName: "Test",
        lastName: "User",
        role: "LICENSEE",
        createdAt: new Date(),
        updatedAt: new Date(),
        ageGroup: null,
        category: null,
        clubId: null,
        clubName: null,
        birthDate: null,
        nationalRanking: null,
        passportLevelLatin: null,
        passportLevelStandard: null,
        competitionLevel: null,
        license: null,
      };

      mockPrismaService.user.findUnique.mockResolvedValue(mockUser);
      mockPrismaService.user.updateMany = jest
        .fn()
        .mockRejectedValue(new Error("DB timeout"));

      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      (bcrypt.getRounds as jest.Mock).mockReturnValue(6);
      (bcrypt.hash as jest.Mock).mockResolvedValue("new-hash-12-rounds");

      const result = await service.validateUser("test@example.com", "password");
      expect(result).not.toBeNull();
    });

    it("should not throw when computing the new hash fails, and keeps the verified hash only", async () => {
      mockPrismaService.user.findUnique.mockResolvedValue({
        id: "user-1",
        email: "test@example.com",
        password: "hashed-with-6-rounds",
        firstName: "Test",
        lastName: "User",
        role: "LICENSEE",
        license: null,
      });
      mockPrismaService.user.updateMany = jest.fn();

      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      (bcrypt.getRounds as jest.Mock).mockReturnValue(6);
      (bcrypt.hash as jest.Mock).mockRejectedValue(new Error("bcrypt failed"));

      const result = await service.validateUser("test@example.com", "password");

      expect(result).not.toBeNull();
      expect(result?.verifiedPasswordHashes).toHaveLength(1);
      expect(mockPrismaService.user.updateMany).not.toHaveBeenCalled();
    });

    it("should NOT rehash password when existing hash already has 12 rounds", async () => {
      const mockUser = {
        id: "user-1",
        email: "test@example.com",
        password: "hashed-with-12-rounds",
        firstName: "Test",
        lastName: "User",
        role: "LICENSEE",
        createdAt: new Date(),
        updatedAt: new Date(),
        ageGroup: null,
        category: null,
        clubId: null,
        clubName: null,
        birthDate: null,
        nationalRanking: null,
        passportLevelLatin: null,
        passportLevelStandard: null,
        competitionLevel: null,
        license: null,
      };

      mockPrismaService.user.findUnique.mockResolvedValue(mockUser);
      mockPrismaService.user.updateMany = jest.fn();

      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      (bcrypt.getRounds as jest.Mock).mockReturnValue(12);

      await service.validateUser("test@example.com", "password");

      expect(bcrypt.hash).not.toHaveBeenCalled();
      expect(mockPrismaService.user.updateMany).not.toHaveBeenCalled();
    });
  });

  describe("impersonate (#545)", () => {
    const licenseeTarget = {
      id: "target-1",
      email: "lic@test.com",
      role: UserRole.LICENSEE,
      firstName: "L",
      lastName: "T",
      clubId: null,
      clubName: null,
    };

    it("admin impersonne un licencié : token signé avec impersonatedBy + audit", async () => {
      mockPrismaService.user.findUnique.mockResolvedValue(licenseeTarget);
      mockPrismaService.impersonationLog.create.mockResolvedValue({
        id: "log-1",
      });
      mockJwtService.sign.mockReturnValue("imp-token");

      const res = await service.impersonate(
        "admin-1",
        [UserRole.ADMIN],
        { userId: "target-1" },
        undefined,
        "1.2.3.4",
      );

      expect(res.access_token).toBe("imp-token");
      // The token names its journal row (#733) and lives 15 minutes.
      expect(mockJwtService.sign).toHaveBeenCalledWith(
        expect.objectContaining({
          sub: "target-1",
          impersonatedBy: "admin-1",
          impersonationLogId: "log-1",
        }),
        { expiresIn: "15m" },
      );
      expect(mockPrismaService.impersonationLog.create).toHaveBeenCalledWith({
        data: {
          actorId: "admin-1",
          actorRole: UserRole.ADMIN,
          targetUserId: "target-1",
          targetRole: UserRole.LICENSEE,
          reason: null,
          ip: "1.2.3.4",
        },
        select: { id: true },
      });
    });

    it("admin peut cibler un compte staff, motif conservé (#733)", async () => {
      mockPrismaService.user.findUnique.mockResolvedValue({
        ...licenseeTarget,
        role: UserRole.STAFF,
      });
      mockPrismaService.impersonationLog.create.mockResolvedValue({
        id: "log-2",
      });
      mockJwtService.sign.mockReturnValue("imp-token");

      await expect(
        service.impersonate(
          "admin-1",
          [UserRole.ADMIN],
          { userId: "target-1" },
          "  Ticket 42  ",
          undefined,
        ),
      ).resolves.toHaveProperty("access_token", "imp-token");
      expect(mockPrismaService.impersonationLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            targetRole: UserRole.STAFF,
            reason: "Ticket 42",
            ip: null,
          }),
        }),
      );
    });

    it("refuse d'impersonner un compte désactivé", async () => {
      mockPrismaService.user.findUnique.mockResolvedValue({
        ...licenseeTarget,
        disabledAt: new Date(),
        club: null,
      });
      await expect(
        service.impersonate(
          "admin-1",
          [UserRole.ADMIN],
          { userId: "target-1" },
          undefined,
          undefined,
        ),
      ).rejects.toThrow(new ForbiddenException("Ce compte est désactivé."));
      expect(mockJwtService.sign).not.toHaveBeenCalled();
    });

    it("refuse d'impersonner un admin", async () => {
      mockPrismaService.user.findUnique.mockResolvedValue({
        ...licenseeTarget,
        role: UserRole.ADMIN,
      });
      await expect(
        service.impersonate(
          "admin-1",
          [UserRole.ADMIN],
          { userId: "target-1" },
          undefined,
          undefined,
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(mockPrismaService.impersonationLog.create).not.toHaveBeenCalled();
    });

    it.each([
      ["licencié", [UserRole.LICENSEE]],
      ["staff (#733)", [UserRole.STAFF]],
      ["club + staff (#733)", [UserRole.CLUB, UserRole.STAFF]],
    ])(
      "refuse un acteur non admin (%s), sans rien journaliser",
      async (_label, roles) => {
        mockPrismaService.user.findUnique.mockResolvedValue(licenseeTarget);
        await expect(
          service.impersonate(
            "u-1",
            roles,
            { userId: "target-1" },
            "support",
            undefined,
          ),
        ).rejects.toThrow(
          new ForbiddenException("Impersonation réservée à l'administrateur."),
        );
        expect(mockPrismaService.user.findUnique).not.toHaveBeenCalled();
        expect(
          mockPrismaService.impersonationLog.create,
        ).not.toHaveBeenCalled();
        expect(mockJwtService.sign).not.toHaveBeenCalled();
      },
    );

    it("refuse de s'impersonner soi-même", async () => {
      mockPrismaService.user.findUnique.mockResolvedValue({
        ...licenseeTarget,
        id: "admin-1",
      });
      await expect(
        service.impersonate(
          "admin-1",
          [UserRole.ADMIN],
          { userId: "admin-1" },
          undefined,
          undefined,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it("finds the target by email whatever its casing (#465)", async () => {
      mockPrismaService.$queryRaw.mockResolvedValueOnce([]);
      await expect(
        service.impersonate(
          "admin-1",
          [UserRole.ADMIN],
          { email: " Ghost@Test.com " },
          undefined,
          undefined,
        ),
      ).rejects.toThrow(NotFoundException);
      expect(mockPrismaService.$queryRaw).toHaveBeenCalledWith(
        emailLookupFor("ghost@test.com"),
      );
      expect(mockPrismaService.user.findUnique).not.toHaveBeenCalled();
    });

    it("refuses an e-mail shared by two accounts differing only by case (#465)", async () => {
      mockPrismaService.$queryRaw.mockResolvedValueOnce([
        { id: "a", email: "Twin@test.com" },
        { id: "b", email: "twin@Test.com" },
      ]);
      await expect(
        service.impersonate(
          "admin-1",
          [UserRole.ADMIN],
          { email: "TWIN@test.com" },
          undefined,
          undefined,
        ),
      ).rejects.toThrow(NotFoundException);
    });

    it("cible introuvable → NotFound", async () => {
      mockPrismaService.user.findUnique.mockResolvedValue(null);
      await expect(
        service.impersonate(
          "admin-1",
          [UserRole.ADMIN],
          { email: "ghost@test.com" },
          undefined,
          undefined,
        ),
      ).rejects.toThrow(NotFoundException);
    });

    it("refuse d'impersonner un compte dont le rôle ADMIN est un rôle supplémentaire", async () => {
      mockPrismaService.user.findUnique.mockResolvedValue({
        ...licenseeTarget,
        role: UserRole.LICENSEE,
        extraRoles: [UserRole.ADMIN],
      });
      await expect(
        service.impersonate(
          "admin-1",
          [UserRole.ADMIN],
          { userId: "target-1" },
          undefined,
          undefined,
        ),
      ).rejects.toThrow("Impossible d'impersonner un administrateur.");
    });

    it("applique les règles admin à un acteur ADMIN + STAFF", async () => {
      mockPrismaService.user.findUnique.mockResolvedValue({
        ...licenseeTarget,
        role: UserRole.LICENSEE,
        extraRoles: [UserRole.STAFF],
      });
      mockPrismaService.impersonationLog.create.mockResolvedValue({});
      mockJwtService.sign.mockReturnValue("imp-token");
      await expect(
        service.impersonate(
          "a1",
          [UserRole.STAFF, UserRole.ADMIN],
          { userId: "target-1" },
          undefined,
          undefined,
        ),
      ).resolves.toHaveProperty("access_token");
    });

    it("journalise le rôle qui autorise l'impersonation (principal LICENSEE + ADMIN supplémentaire → ADMIN)", async () => {
      // Distinct rows: the target first; an actor row with main role LICENSEE
      // would leak into actorRole if it were still read from the database.
      mockPrismaService.user.findUnique.mockImplementation(
        ({ where }: { where: { id?: string } }) =>
          Promise.resolve(
            where.id === "target-1"
              ? { ...licenseeTarget, role: UserRole.CLUB }
              : { role: UserRole.LICENSEE },
          ),
      );
      mockPrismaService.impersonationLog.create.mockResolvedValue({
        id: "log-1",
      });
      mockJwtService.sign.mockReturnValue("imp-token");

      await service.impersonate(
        "admin-1",
        [UserRole.LICENSEE, UserRole.ADMIN],
        { userId: "target-1" },
        undefined,
        undefined,
      );

      expect(mockPrismaService.impersonationLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          actorRole: UserRole.ADMIN,
          targetRole: UserRole.CLUB,
        }),
        select: { id: true },
      });
      expect(mockPrismaService.user.findUnique).toHaveBeenCalledTimes(1);
    });

    describe("stopImpersonation (#733)", () => {
      it("clôt exactement la ligne du journal portée par le jeton", async () => {
        mockPrismaService.impersonationLog.updateMany.mockResolvedValue({
          count: 1,
        });

        await service.stopImpersonation("admin-1", "log-1");

        expect(
          mockPrismaService.impersonationLog.updateMany,
        ).toHaveBeenCalledWith({
          where: { id: "log-1", actorId: "admin-1", endedAt: null },
          data: { endedAt: expect.any(Date) },
        });
        expect(
          mockPrismaService.impersonationLog.findFirst,
        ).not.toHaveBeenCalled();
      });

      it("ne fait rien sans identifiant de session", async () => {
        await service.stopImpersonation("admin-1", undefined);
        expect(
          mockPrismaService.impersonationLog.updateMany,
        ).not.toHaveBeenCalled();
      });

      it("ignore une ligne déjà close ou d'un autre acteur", async () => {
        mockPrismaService.impersonationLog.updateMany.mockResolvedValue({
          count: 0,
        });
        await expect(
          service.stopImpersonation("admin-2", "log-1"),
        ).resolves.toBeUndefined();
      });
    });
  });
});

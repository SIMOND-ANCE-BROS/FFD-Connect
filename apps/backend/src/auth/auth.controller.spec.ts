import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { Test, TestingModule } from "@nestjs/testing";
import { AuthController } from "./auth.controller";
import { AuthPasswordService } from "./auth-password.service";
import { AuthService } from "./auth.service";
import { AuthTokenService } from "./auth-token.service";
import { ParentalConsentService } from "../parental-consent/parental-consent.service";
import { STORE_REVIEW_IMPERSONATION_MESSAGE } from "./store-review/store-review-protection";
import { ThrottlerUserGuard } from "../common/guards/throttler-user.guard";
import { IdentifierThrottlerGuard } from "../common/guards/identifier-throttler.guard";
import { ROLES_KEY } from "./decorators/roles.decorator";
import { RolesGuard } from "./guards/roles.guard";
import { JwtAuthGuard } from "./jwt-auth.guard";
import { NoImpersonationGuard } from "./no-impersonation.guard";

describe("AuthController", () => {
  let controller: AuthController;
  let authService: AuthService;
  let authTokenService: AuthTokenService;
  let authPasswordService: AuthPasswordService;

  const mockAuthService = {
    register: jest.fn(),
    login: jest.fn(),
    validateUser: jest.fn(),
    impersonate: jest.fn(),
    stopImpersonation: jest.fn(),
  };

  const mockAuthTokenService = {
    refreshAccessToken: jest.fn(),
    revokeRefreshToken: jest.fn(),
  };

  const mockAuthPasswordService = {
    forgotPassword: jest.fn(),
    resetPassword: jest.fn(),
    changePassword: jest.fn(),
  };

  const mockParentalConsentService = {
    requestAfterRegistration: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: AuthService, useValue: mockAuthService },
        { provide: AuthTokenService, useValue: mockAuthTokenService },
        { provide: AuthPasswordService, useValue: mockAuthPasswordService },
        {
          provide: ParentalConsentService,
          useValue: mockParentalConsentService,
        },
      ],
    })
      .overrideGuard(ThrottlerUserGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(IdentifierThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<AuthController>(AuthController);
    authService = module.get<AuthService>(AuthService);
    authTokenService = module.get<AuthTokenService>(AuthTokenService);
    authPasswordService = module.get<AuthPasswordService>(AuthPasswordService);
    jest.clearAllMocks();
  });

  it("should be defined", () => {
    expect(controller).toBeDefined();
  });

  describe("register (#61 parental consent)", () => {
    const body = {
      email: "lea@example.com",
      password: "Secret123!",
      licenseNumber: "20120101-mar-le01",
      lastName: "Martin",
      firstName: "Léa",
    };
    const registered = { access_token: "a", user: { id: "u-minor" } };

    it("sends the consent request when the form carries a parent's address", async () => {
      mockAuthService.register.mockResolvedValue(registered);

      const result = await controller.register({
        ...body,
        parentEmail: "parent@example.com",
      });

      expect(result).toBe(registered);
      expect(
        mockParentalConsentService.requestAfterRegistration,
      ).toHaveBeenCalledWith("u-minor", "parent@example.com");
    });

    it("sends nothing without a parent's address", async () => {
      mockAuthService.register.mockResolvedValue(registered);

      await controller.register(body);

      expect(
        mockParentalConsentService.requestAfterRegistration,
      ).not.toHaveBeenCalled();
    });

    it("sends nothing when the registration fails", async () => {
      mockAuthService.register.mockRejectedValue(new Error("taken"));

      await expect(
        controller.register({ ...body, parentEmail: "parent@example.com" }),
      ).rejects.toThrow("taken");
      expect(
        mockParentalConsentService.requestAfterRegistration,
      ).not.toHaveBeenCalled();
    });
  });

  describe("login", () => {
    it("should return token if validation succeeds", async () => {
      const mockReq = { username: "user", password: "pwd" };
      const mockUser = { id: "u1" };
      const mockResult = { access_token: "token" };

      mockAuthService.validateUser.mockResolvedValue(mockUser);
      mockAuthService.login.mockResolvedValue(mockResult);

      const result = await controller.login(mockReq);

      expect(authService.validateUser).toHaveBeenCalledWith("user", "pwd");
      expect(authService.login).toHaveBeenCalledWith(mockUser);
      expect(result).toBe(mockResult);
    });

    it("should throw UnauthorizedException if validation fails", async () => {
      const mockReq = { username: "user", password: "pwd" };
      mockAuthService.validateUser.mockResolvedValue(null);

      await expect(controller.login(mockReq)).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });

  describe("refresh", () => {
    it("should return new tokens", async () => {
      const mockResult = { access_token: "new", refresh_token: "new-ref" };
      mockAuthTokenService.refreshAccessToken.mockResolvedValue(mockResult);

      const result = await controller.refresh({
        refresh_token: "old-token",
      });
      expect(result).toBe(mockResult);
      expect(authTokenService.refreshAccessToken).toHaveBeenCalledWith(
        "old-token",
        undefined,
      );
    });

    it("passes the bearer access token along to spot a deleted account (#935)", async () => {
      mockAuthTokenService.refreshAccessToken.mockResolvedValue({});

      await controller.refresh(
        { refresh_token: "old-token" },
        "Bearer expired.jwt",
      );

      expect(authTokenService.refreshAccessToken).toHaveBeenCalledWith(
        "old-token",
        "expired.jwt",
      );
    });

    it.each(["", "Basic abc", "Bearer", "Bearer  "])(
      "ignores an Authorization header that carries no bearer token (%p)",
      async (header) => {
        mockAuthTokenService.refreshAccessToken.mockResolvedValue({});

        await controller.refresh({ refresh_token: "old-token" }, header);

        expect(authTokenService.refreshAccessToken).toHaveBeenCalledWith(
          "old-token",
          undefined,
        );
      },
    );
  });

  describe("logout", () => {
    it("should return success when token revoked", async () => {
      mockAuthTokenService.revokeRefreshToken.mockResolvedValue(true);

      const result = await controller.logout({ refresh_token: "tok" });
      expect(result).toEqual({
        success: true,
        message: "Logged out successfully",
      });
    });

    it("should throw when token invalid", async () => {
      mockAuthTokenService.revokeRefreshToken.mockResolvedValue(false);
      await expect(controller.logout({ refresh_token: "bad" })).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it("documents the route as it behaves: no bearer auth, 201 on success (#980)", () => {
      const handler = AuthController.prototype.logout;
      // The refresh token is the proof: no guard, so no bearer scheme.
      expect(Reflect.getMetadata("__guards__", handler)).toBeUndefined();
      expect(
        Reflect.getMetadata("swagger/apiSecurity", handler),
      ).toBeUndefined();
      const responses = Reflect.getMetadata(
        "swagger/apiResponse",
        handler,
      ) as Record<string, unknown>;
      expect(Object.keys(responses).sort()).toEqual(["201", "401"]);
    });
  });

  describe("forgotPassword", () => {
    it("should call service", async () => {
      mockAuthPasswordService.forgotPassword.mockResolvedValue({
        success: true,
      });
      const result = await controller.forgotPassword({ email: "u@test.com" });
      expect(result).toEqual({ success: true });
      expect(authPasswordService.forgotPassword).toHaveBeenCalledWith(
        "u@test.com",
      );
    });
  });

  describe("resetPassword", () => {
    it("should call service", async () => {
      mockAuthPasswordService.resetPassword.mockResolvedValue({
        success: true,
      });
      const result = await controller.resetPassword({
        token: "t",
        newPassword: "ValidPass1!",
      });
      expect(result).toEqual({ success: true });
      expect(authPasswordService.resetPassword).toHaveBeenCalledWith(
        "t",
        "ValidPass1!",
      );
    });
  });

  describe("changePassword", () => {
    it("should call service with user id", async () => {
      mockAuthPasswordService.changePassword.mockResolvedValue({
        success: true,
      });
      const req = { user: { userId: "u1" } } as never;
      const result = await controller.changePassword(req, {
        currentPassword: "Old1!",
        newPassword: "NewValid1!",
        refresh_token: "mine",
      });
      expect(result).toEqual({ success: true });
      expect(authPasswordService.changePassword).toHaveBeenCalledWith(
        "u1",
        "Old1!",
        "NewValid1!",
        "mine",
      );
    });
  });
  describe("impersonate", () => {
    const body = { targetEmail: "jane@x.fr" };

    it("refuses the store-review account (flag read from the database by JwtStrategy)", async () => {
      const req = {
        user: {
          userId: "review-1",
          roles: [UserRole.ADMIN],
          storeReview: true,
        },
        ip: "1.1.1.1",
      } as never;
      await expect(controller.impersonate(req, body)).rejects.toThrow(
        new ForbiddenException(STORE_REVIEW_IMPERSONATION_MESSAGE),
      );
      expect(mockAuthService.impersonate).not.toHaveBeenCalled();
    });

    it("lets a regular admin impersonate", async () => {
      mockAuthService.impersonate.mockResolvedValue({ access_token: "t" });
      const req = {
        user: { userId: "admin-1", roles: [UserRole.ADMIN] },
        ip: "1.1.1.1",
      } as never;
      await expect(controller.impersonate(req, body)).resolves.toEqual({
        access_token: "t",
      });
      expect(mockAuthService.impersonate).toHaveBeenCalledWith(
        "admin-1",
        [UserRole.ADMIN],
        { userId: undefined, email: "jane@x.fr" },
        undefined,
        "1.1.1.1",
      );
    });

    it("is ADMIN-only, refused from inside a session and throttled per admin (#733)", () => {
      const handler = AuthController.prototype.impersonate;
      expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual([UserRole.ADMIN]);
      // JwtAuthGuard first (it fills req.user), then no chained session.
      const guards = Reflect.getMetadata("__guards__", handler) as unknown[];
      expect(guards).toEqual([
        JwtAuthGuard,
        NoImpersonationGuard,
        RolesGuard,
        ThrottlerUserGuard,
      ]);
      expect(Reflect.getMetadata("THROTTLER:LIMITdefault", handler)).toBe(5);
      expect(Reflect.getMetadata("THROTTLER:TTLdefault", handler)).toBe(60000);
    });
  });

  describe("stopImpersonation (#733)", () => {
    it("closes the journal row named by the impersonation token", async () => {
      const req = {
        user: {
          userId: "target-1",
          roles: [UserRole.LICENSEE],
          impersonatedBy: "admin-1",
          impersonationLogId: "log-1",
        },
      } as never;
      await expect(controller.stopImpersonation(req)).resolves.toEqual({
        message: "Impersonation arrêtée",
      });
      expect(mockAuthService.stopImpersonation).toHaveBeenCalledWith(
        "admin-1",
        "log-1",
      );
    });

    it("does nothing outside an impersonation session", async () => {
      const req = {
        user: { userId: "admin-1", roles: [UserRole.ADMIN] },
      } as never;
      await expect(controller.stopImpersonation(req)).resolves.toEqual({
        message: "Impersonation arrêtée",
      });
      expect(mockAuthService.stopImpersonation).not.toHaveBeenCalled();
    });
  });
});

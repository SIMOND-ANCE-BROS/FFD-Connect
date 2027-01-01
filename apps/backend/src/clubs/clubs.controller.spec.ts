import { GUARDS_METADATA } from "@nestjs/common/constants";
import { RolesGuard } from "../auth/guards/roles.guard";
import { NoImpersonationGuard } from "../auth/no-impersonation.guard";
import { Test, TestingModule } from "@nestjs/testing";
import { PaymentProvider } from "@prisma/client";
import { ClubPaymentProviderQueryService } from "./club-payment-provider.query-service";
import { ClubPaymentProviderService } from "./club-payment-provider.service";
import { ClubRegistrationModeQueryService } from "./club-registration-mode.query-service";
import { ClubsController } from "./clubs.controller";
import { ClubsHelloAssoService } from "./clubs-helloasso.service";
import { PartnerRequestQueryService } from "./partner-request-query.service";
import { PartnerRequestService } from "./partner-request.service";
import { PartnershipQueryService } from "./partnership-query.service";
import { PartnershipService } from "./partnership.service";
import { SoloTeamService } from "./solo-team.service";
import type { RequestWithUser } from "../auth/interfaces/jwt-payload.interface";

describe("ClubsController", () => {
  let controller: ClubsController;

  const mockClubsHelloAssoService = {
    getMyClubHelloAssoStatus: jest.fn(),
    connectHelloAsso: jest.fn(),
    disconnectHelloAsso: jest.fn(),
    setRegistrationMode: jest.fn(),
  };

  const mockPartnershipQueryService = {
    getPartnerships: jest.fn(),
    getClubsForPartnership: jest.fn(),
    getMembersForPartnership: jest.fn(),
  };

  const mockPartnershipService = {
    createPartnership: jest.fn(),
    endPartnership: jest.fn(),
    validatePartnership: jest.fn(),
  };

  const mockSoloTeamService = {
    getSoloTeams: jest.fn(),
    createSoloTeam: jest.fn(),
    getSoloTeam: jest.fn(),
    addSoloTeamMember: jest.fn(),
    removeSoloTeamMember: jest.fn(),
  };

  const mockPartnerRequestService = { validate: jest.fn() };
  const mockPartnerRequestQueryService = { getForClub: jest.fn() };

  const mockRegistrationModeQuery = { getMyClubRegistrationMode: jest.fn() };
  const mockPaymentProviderQuery = { getMyClubPaymentProvider: jest.fn() };
  const mockPaymentProviderService = { setMyClubPaymentProvider: jest.fn() };

  const req = { user: { userId: "user-1" } } as unknown as RequestWithUser;

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ClubsController],
      providers: [
        { provide: ClubsHelloAssoService, useValue: mockClubsHelloAssoService },
        {
          provide: ClubRegistrationModeQueryService,
          useValue: mockRegistrationModeQuery,
        },
        {
          provide: ClubPaymentProviderQueryService,
          useValue: mockPaymentProviderQuery,
        },
        {
          provide: ClubPaymentProviderService,
          useValue: mockPaymentProviderService,
        },
        {
          provide: PartnershipQueryService,
          useValue: mockPartnershipQueryService,
        },
        { provide: PartnershipService, useValue: mockPartnershipService },
        { provide: SoloTeamService, useValue: mockSoloTeamService },
        { provide: PartnerRequestService, useValue: mockPartnerRequestService },
        {
          provide: PartnerRequestQueryService,
          useValue: mockPartnerRequestQueryService,
        },
      ],
    }).compile();

    controller = module.get<ClubsController>(ClubsController);
  });

  // ─── Payment connector (#388) ───────────────────────────────────────────────

  describe("payment provider", () => {
    const status = {
      clubName: "Club A",
      paymentProvider: "HELLOASSO",
      configured: true,
      selectableProviders: ["HELLOASSO"],
    };

    it("reads the club's connector for the caller", async () => {
      mockPaymentProviderQuery.getMyClubPaymentProvider.mockResolvedValue(
        status,
      );

      await expect(controller.getPaymentProvider(req)).resolves.toBe(status);
      expect(
        mockPaymentProviderQuery.getMyClubPaymentProvider,
      ).toHaveBeenCalledWith("user-1");
    });

    it("sets the club's connector for the caller", async () => {
      mockPaymentProviderService.setMyClubPaymentProvider.mockResolvedValue(
        status,
      );
      const body = { paymentProvider: PaymentProvider.HELLOASSO };

      await expect(controller.setPaymentProvider(req, body)).resolves.toBe(
        status,
      );
      expect(
        mockPaymentProviderService.setMyClubPaymentProvider,
      ).toHaveBeenCalledWith("user-1", body);
    });
  });

  // ─── Registration mode ───────────────────────────────────────────────────────

  describe("getMyClubRegistrationMode", () => {
    it("returns the wrapped mode", async () => {
      mockRegistrationModeQuery.getMyClubRegistrationMode.mockResolvedValue(
        "CLUB_ONLY",
      );

      const result = await controller.getMyClubRegistrationMode(req);

      expect(result).toEqual({ registrationMode: "CLUB_ONLY" });
      expect(
        mockRegistrationModeQuery.getMyClubRegistrationMode,
      ).toHaveBeenCalledWith("user-1");
    });

    it("wraps null when user has no club", async () => {
      mockRegistrationModeQuery.getMyClubRegistrationMode.mockResolvedValue(
        null,
      );

      const result = await controller.getMyClubRegistrationMode(req);

      expect(result).toEqual({ registrationMode: null });
    });
  });

  describe("setRegistrationMode", () => {
    it("delegates to service with userId and mode", async () => {
      mockClubsHelloAssoService.setRegistrationMode.mockResolvedValue({
        registrationMode: "CLUB_ONLY",
      });

      const result = await controller.setRegistrationMode(req, {
        registrationMode: "CLUB_ONLY",
      });

      expect(
        mockClubsHelloAssoService.setRegistrationMode,
      ).toHaveBeenCalledWith("user-1", "CLUB_ONLY");
      expect(result).toEqual({ registrationMode: "CLUB_ONLY" });
    });
  });

  // ─── HelloAsso ───────────────────────────────────────────────────────────────

  describe("getHelloAssoStatus", () => {
    it("delegates to service", async () => {
      mockClubsHelloAssoService.getMyClubHelloAssoStatus.mockResolvedValue({
        connected: true,
      });

      const result = await controller.getHelloAssoStatus(req);

      expect(
        mockClubsHelloAssoService.getMyClubHelloAssoStatus,
      ).toHaveBeenCalledWith("user-1");
      expect(result).toEqual({ connected: true });
    });
  });

  it("disconnectHelloAsso acts on the caller's own club", async () => {
    const answer = { clubName: "Club", helloAssoConnected: false };
    mockClubsHelloAssoService.disconnectHelloAsso.mockResolvedValue(answer);
    await expect(controller.disconnectHelloAsso(req)).resolves.toEqual(answer);
    expect(mockClubsHelloAssoService.disconnectHelloAsso).toHaveBeenCalledWith(
      "user-1",
    );
  });

  describe("connectHelloAsso", () => {
    it("delegates to service", async () => {
      const body = {
        clientId: "c",
        clientSecret: "s",
        organizationSlug: "org",
      };
      mockClubsHelloAssoService.connectHelloAsso.mockResolvedValue({
        connected: true,
      });

      const result = await controller.connectHelloAsso(req, body);

      expect(mockClubsHelloAssoService.connectHelloAsso).toHaveBeenCalledWith(
        "user-1",
        body,
      );
      expect(result).toEqual({ connected: true });
    });
  });

  // ─── Partnerships ─────────────────────────────────────────────────────────────

  describe("getPartnerships", () => {
    it("passes activeOnly=true by default (no param)", async () => {
      mockPartnershipQueryService.getPartnerships.mockResolvedValue([]);

      await controller.getPartnerships(req);

      expect(mockPartnershipQueryService.getPartnerships).toHaveBeenCalledWith(
        "user-1",
        true,
      );
    });

    it("passes activeOnly=false when query param is 'false'", async () => {
      mockPartnershipQueryService.getPartnerships.mockResolvedValue([]);

      await controller.getPartnerships(req, "false");

      expect(mockPartnershipQueryService.getPartnerships).toHaveBeenCalledWith(
        "user-1",
        false,
      );
    });

    it("passes activeOnly=true for any other string", async () => {
      mockPartnershipQueryService.getPartnerships.mockResolvedValue([]);

      await controller.getPartnerships(req, "true");

      expect(mockPartnershipQueryService.getPartnerships).toHaveBeenCalledWith(
        "user-1",
        true,
      );
    });
  });

  describe("createPartnership", () => {
    it("delegates to service", async () => {
      const body = { memberId: "m1", partnerId: "m2" };
      mockPartnershipService.createPartnership.mockResolvedValue({ id: "p1" });

      const result = await controller.createPartnership(req, body as any);

      expect(mockPartnershipService.createPartnership).toHaveBeenCalledWith(
        "user-1",
        body,
      );
      expect(result).toEqual({ id: "p1" });
    });
  });

  describe("endPartnership", () => {
    it("delegates to service with id and body", async () => {
      const body = { endDate: "2026-01-01" };
      mockPartnershipService.endPartnership.mockResolvedValue({ id: "p1" });

      const result = await controller.endPartnership(req, "p1", body);

      expect(mockPartnershipService.endPartnership).toHaveBeenCalledWith(
        "user-1",
        "p1",
        body,
      );
      expect(result).toEqual({ id: "p1" });
    });
  });

  describe("validatePartnership", () => {
    it("delegates accepted=true to service", async () => {
      mockPartnershipService.validatePartnership.mockResolvedValue({
        id: "p1",
      });

      await controller.validatePartnership(req, "p1", { accepted: true });

      expect(mockPartnershipService.validatePartnership).toHaveBeenCalledWith(
        "user-1",
        "p1",
        true,
      );
    });

    it("delegates accepted=false to service", async () => {
      mockPartnershipService.validatePartnership.mockResolvedValue({
        id: "p1",
      });

      await controller.validatePartnership(req, "p1", { accepted: false });

      expect(mockPartnershipService.validatePartnership).toHaveBeenCalledWith(
        "user-1",
        "p1",
        false,
      );
    });
  });

  describe("getClubsForPartnership", () => {
    it("delegates to service", async () => {
      mockPartnershipQueryService.getClubsForPartnership.mockResolvedValue([
        { id: "c1" },
      ]);

      const result = await controller.getClubsForPartnership(req);

      expect(
        mockPartnershipQueryService.getClubsForPartnership,
      ).toHaveBeenCalledWith("user-1");
      expect(result).toEqual([{ id: "c1" }]);
    });
  });

  describe("getMembersForPartnership", () => {
    it("delegates without secondaryClubId", async () => {
      mockPartnershipQueryService.getMembersForPartnership.mockResolvedValue(
        [],
      );

      await controller.getMembersForPartnership(req);

      expect(
        mockPartnershipQueryService.getMembersForPartnership,
      ).toHaveBeenCalledWith("user-1", undefined);
    });

    it("delegates with secondaryClubId", async () => {
      mockPartnershipQueryService.getMembersForPartnership.mockResolvedValue(
        [],
      );

      await controller.getMembersForPartnership(req, "club-2");

      expect(
        mockPartnershipQueryService.getMembersForPartnership,
      ).toHaveBeenCalledWith("user-1", "club-2");
    });
  });

  // ─── Solo Teams ──────────────────────────────────────────────────────────────

  describe("getSoloTeams", () => {
    it("delegates to service", async () => {
      mockSoloTeamService.getSoloTeams.mockResolvedValue([{ id: "st1" }]);

      const result = await controller.getSoloTeams(req);

      expect(mockSoloTeamService.getSoloTeams).toHaveBeenCalledWith("user-1");
      expect(result).toEqual([{ id: "st1" }]);
    });
  });

  describe("createSoloTeam", () => {
    it("delegates to service", async () => {
      const body = { name: "Team Alpha" };
      mockSoloTeamService.createSoloTeam.mockResolvedValue({ id: "st1" });

      const result = await controller.createSoloTeam(req, body as any);

      expect(mockSoloTeamService.createSoloTeam).toHaveBeenCalledWith(
        "user-1",
        body,
      );
      expect(result).toEqual({ id: "st1" });
    });
  });

  describe("getSoloTeam", () => {
    it("delegates to service with id", async () => {
      mockSoloTeamService.getSoloTeam.mockResolvedValue({ id: "st1" });

      const result = await controller.getSoloTeam(req, "st1");

      expect(mockSoloTeamService.getSoloTeam).toHaveBeenCalledWith(
        "user-1",
        "st1",
      );
      expect(result).toEqual({ id: "st1" });
    });
  });

  describe("addSoloTeamMember", () => {
    it("delegates to service", async () => {
      mockSoloTeamService.addSoloTeamMember.mockResolvedValue({ id: "st1" });

      const result = await controller.addSoloTeamMember(req, "st1", {
        userId: "u2",
      });

      expect(mockSoloTeamService.addSoloTeamMember).toHaveBeenCalledWith(
        "user-1",
        "st1",
        "u2",
      );
      expect(result).toEqual({ id: "st1" });
    });
  });

  describe("removeSoloTeamMember", () => {
    it("delegates to service", async () => {
      mockSoloTeamService.removeSoloTeamMember.mockResolvedValue({ id: "st1" });

      const result = await controller.removeSoloTeamMember(req, "st1", "u2");

      expect(mockSoloTeamService.removeSoloTeamMember).toHaveBeenCalledWith(
        "user-1",
        "st1",
        "u2",
      );
      expect(result).toEqual({ id: "st1" });
    });
  });

  // ─── Couple requests of licensees (#875) ─────────────────────────────────────

  describe("getPartnerRequests", () => {
    it("delegates to the query service with the organiser", async () => {
      mockPartnerRequestQueryService.getForClub.mockResolvedValue([]);

      await expect(controller.getPartnerRequests(req)).resolves.toEqual([]);
      expect(mockPartnerRequestQueryService.getForClub).toHaveBeenCalledWith(
        "user-1",
      );
    });
  });

  describe("validatePartnerRequest", () => {
    it("is refused during a support session", () => {
      expect(
        Reflect.getMetadata(
          GUARDS_METADATA,
          ClubsController.prototype.validatePartnerRequest,
        ),
      ).toEqual([NoImpersonationGuard, RolesGuard]);
    });

    it("delegates the decision to the service", async () => {
      const validated = {
        id: "req-1",
        status: "ACCEPTED",
        partnershipId: "p-1",
        partnershipStatus: "ACTIVE",
      };
      mockPartnerRequestService.validate.mockResolvedValue(validated);

      const result = await controller.validatePartnerRequest(req, "req-1", {
        accepted: true,
      });

      expect(mockPartnerRequestService.validate).toHaveBeenCalledWith(
        "user-1",
        "req-1",
        true,
      );
      expect(result).toBe(validated);
    });
  });
});

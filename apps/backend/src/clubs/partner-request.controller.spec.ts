import { GUARDS_METADATA } from "@nestjs/common/constants";
import { Test } from "@nestjs/testing";
import { PartnerRequestStatus, UserRole } from "@prisma/client";
import { ROLES_KEY } from "../auth/decorators/roles.decorator";
import { RolesGuard } from "../auth/guards/roles.guard";
import type { RequestWithUser } from "../auth/interfaces/jwt-payload.interface";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { NoImpersonationGuard } from "../auth/no-impersonation.guard";
import { PartnerRequestController } from "./partner-request.controller";
import { PartnerRequestQueryService } from "./partner-request-query.service";
import { PartnerRequestService } from "./partner-request.service";

describe("PartnerRequestController", () => {
  let controller: PartnerRequestController;
  const service = { create: jest.fn(), respond: jest.fn(), cancel: jest.fn() };
  const queryService = { getMine: jest.fn() };
  const req = { user: { userId: "alice" } } as unknown as RequestWithUser;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      controllers: [PartnerRequestController],
      providers: [
        { provide: PartnerRequestService, useValue: service },
        { provide: PartnerRequestQueryService, useValue: queryService },
      ],
    }).compile();
    controller = module.get(PartnerRequestController);
  });

  it("is reserved to authenticated licensees", () => {
    expect(
      Reflect.getMetadata(GUARDS_METADATA, PartnerRequestController),
    ).toEqual([JwtAuthGuard, RolesGuard]);
    expect(Reflect.getMetadata(ROLES_KEY, PartnerRequestController)).toEqual([
      UserRole.LICENSEE,
    ]);
  });

  it.each(["create", "respond", "cancel"] as const)(
    "%s is refused during a support session",
    (method) => {
      const handler = PartnerRequestController.prototype[method];
      expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toEqual([
        NoImpersonationGuard,
      ]);
    },
  );

  it("create delegates with the typed number", async () => {
    const created = {
      id: "req-1",
      partnerLicenseNumber: "FFD-2",
      status: PartnerRequestStatus.PENDING_PARTNER,
      createdAt: new Date(),
    };
    service.create.mockResolvedValue(created);

    await expect(
      controller.create(req, { licenseNumber: "FFD-2" }),
    ).resolves.toBe(created);
    expect(service.create).toHaveBeenCalledWith("alice", "FFD-2");
  });

  it("getMine delegates to the query service", async () => {
    queryService.getMine.mockResolvedValue({ sent: [], received: [] });
    await expect(controller.getMine(req)).resolves.toEqual({
      sent: [],
      received: [],
    });
    expect(queryService.getMine).toHaveBeenCalledWith("alice");
  });

  it("respond delegates the partner's answer", async () => {
    service.respond.mockResolvedValue({ id: "req-1", status: "PENDING_CLUB" });
    await controller.respond(req, "req-1", { accepted: true });
    expect(service.respond).toHaveBeenCalledWith("alice", "req-1", true);
  });

  it("cancel delegates to the service", async () => {
    service.cancel.mockResolvedValue({ id: "req-1", status: "CANCELLED" });
    await controller.cancel(req, "req-1");
    expect(service.cancel).toHaveBeenCalledWith("alice", "req-1");
  });
});

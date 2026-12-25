import { GUARDS_METADATA } from "@nestjs/common/constants";
import { UserRole } from "@prisma/client";
import { ROLES_KEY } from "../auth/decorators/roles.decorator";
import type { RequestWithUser } from "../auth/interfaces/jwt-payload.interface";
import { NoImpersonationGuard } from "../auth/no-impersonation.guard";
import { ClubMembershipsController } from "./club-memberships.controller";
import type { ClubMembershipsQueryService } from "./club-memberships.query-service";
import type { ClubMembershipsService } from "./club-memberships.service";

describe("ClubMembershipsController (#647)", () => {
  const req = { user: { userId: "u1" } } as RequestWithUser;
  const query = {
    getMine: jest.fn(),
    getCampaign: jest.fn(),
    getFollowUp: jest.fn(),
  };
  const service = {
    chooseMine: jest.fn(),
    saveCampaign: jest.fn(),
    recordForMember: jest.fn(),
    removeForMember: jest.fn(),
    remindNotRenewed: jest.fn(),
  };
  const controller = new ClubMembershipsController(
    query as unknown as ClubMembershipsQueryService,
    service as unknown as ClubMembershipsService,
  );

  it("always acts for the connected account", async () => {
    const choice = { planId: "p1", paymentMethod: "CASH" as const };
    const record = { ...choice, status: "PAID" as const };
    const campaign = { isOpen: true, plans: [] };
    await controller.getMine(req);
    await controller.chooseMine(req, 2026, choice);
    await controller.getCampaign(req, 2026);
    await controller.saveCampaign(req, 2026, campaign);
    await controller.getFollowUp(req, 2026, { take: 5 });
    await controller.recordForMember(req, 2026, "m1", record);
    await controller.removeForMember(req, 2026, "m1");
    await controller.remindNotRenewed(req, 2026, { id: "r1" });
    expect(query.getMine).toHaveBeenCalledWith("u1");
    expect(service.chooseMine).toHaveBeenCalledWith("u1", 2026, choice);
    expect(query.getCampaign).toHaveBeenCalledWith("u1", 2026);
    expect(service.saveCampaign).toHaveBeenCalledWith("u1", 2026, campaign);
    expect(query.getFollowUp).toHaveBeenCalledWith("u1", 2026, { take: 5 });
    expect(service.recordForMember).toHaveBeenCalledWith(
      "u1",
      2026,
      "m1",
      record,
    );
    expect(service.removeForMember).toHaveBeenCalledWith("u1", 2026, "m1");
    expect(service.remindNotRenewed).toHaveBeenCalledWith("u1", 2026, "r1");
  });

  const methods = ClubMembershipsController.prototype;

  it.each([
    ["getMine", UserRole.LICENSEE],
    ["chooseMine", UserRole.LICENSEE],
    ["getCampaign", UserRole.CLUB],
    ["saveCampaign", UserRole.CLUB],
    ["getFollowUp", UserRole.CLUB],
    ["remindNotRenewed", UserRole.CLUB],
    ["recordForMember", UserRole.CLUB],
    ["removeForMember", UserRole.CLUB],
  ] as const)("%s is for %s accounts only", (method, role) => {
    expect(Reflect.getMetadata(ROLES_KEY, methods[method])).toEqual([role]);
  });

  it.each([
    "chooseMine",
    "saveCampaign",
    "recordForMember",
    "removeForMember",
  ] as const)("%s is refused from a support session", (method) => {
    expect(Reflect.getMetadata(GUARDS_METADATA, methods[method])).toContain(
      NoImpersonationGuard,
    );
  });
});

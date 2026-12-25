import * as sdk from "../../../api/generated";
import { ERROR_MESSAGES } from "../../../constants/errorMessages";
import { ClubMembershipApi } from "../club-membership-api";

jest.mock("../../../api/client", () => ({}));
jest.mock("../../../api/generated", () => ({
  clubMembershipsControllerChooseMine: jest.fn(),
  clubMembershipsControllerGetCampaign: jest.fn(),
  clubMembershipsControllerGetFollowUp: jest.fn(),
  clubMembershipsControllerGetMine: jest.fn(),
  clubMembershipsControllerRecordForMember: jest.fn(),
  clubMembershipsControllerRemindNotRenewed: jest.fn(),
  clubMembershipsControllerRemoveForMember: jest.fn(),
  clubMembershipsControllerSaveCampaign: jest.fn(),
}));

const mocks = sdk as unknown as Record<string, jest.Mock>;
const ok = (data: unknown, status = 200) => ({ data, response: { status } });
const refused = (status: number, message?: unknown) => ({
  error: { message },
  response: { status },
});

describe("ClubMembershipApi (#647)", () => {
  beforeEach(() => jest.clearAllMocks());

  it("sends each call with its season, member and page", async () => {
    Object.values(mocks)
      .filter(jest.isMockFunction)
      .forEach((mock) => mock.mockResolvedValue(ok({})));
    const plans = { isOpen: true, plans: [] };
    const choice = { planId: "p", paymentMethod: "CASH" as const };
    const entry = { ...choice, status: "PAID" as const };
    await ClubMembershipApi.getCampaign(2026);
    await ClubMembershipApi.saveCampaign(2026, plans);
    await ClubMembershipApi.getFollowUp(2026, "PAID", 30);
    await ClubMembershipApi.recordForMember(2026, "m", entry);
    await ClubMembershipApi.chooseMine(2026, choice);
    await ClubMembershipApi.remindNotRenewed(2026, "r");
    expect(
      mocks.clubMembershipsControllerRemindNotRenewed,
    ).toHaveBeenCalledWith({ path: { season: 2026 }, body: { id: "r" } });
    expect(mocks.clubMembershipsControllerGetCampaign).toHaveBeenCalledWith({
      path: { season: 2026 },
    });
    expect(mocks.clubMembershipsControllerSaveCampaign).toHaveBeenCalledWith({
      path: { season: 2026 },
      body: plans,
    });
    expect(mocks.clubMembershipsControllerGetFollowUp).toHaveBeenCalledWith({
      path: { season: 2026 },
      query: { followUp: "PAID", skip: 30, take: 30 },
    });
    expect(mocks.clubMembershipsControllerRecordForMember).toHaveBeenCalledWith(
      { path: { season: 2026, userId: "m" }, body: entry },
    );
    expect(mocks.clubMembershipsControllerChooseMine).toHaveBeenCalledWith({
      path: { season: 2026 },
      body: choice,
    });
  });

  it("shows the server's explanation, never a technical one", async () => {
    const save = mocks.clubMembershipsControllerChooseMine;
    const choose = () =>
      ClubMembershipApi.chooseMine(2026, {
        planId: "p",
        paymentMethod: "CASH",
      });
    save.mockResolvedValueOnce(refused(409, "Déjà réglée."));
    await expect(choose()).rejects.toThrow("Déjà réglée.");
    save.mockResolvedValueOnce(refused(400, ["planId must be a UUID"]));
    await expect(choose()).rejects.toThrow(ERROR_MESSAGES.OPERATION_FAILED);
    save.mockResolvedValueOnce(refused(500, "stack"));
    await expect(choose()).rejects.toThrow(ERROR_MESSAGES.OPERATION_FAILED);
    save.mockResolvedValueOnce({ error: new Error("x") });
    await expect(choose()).rejects.toThrow(ERROR_MESSAGES.NETWORK_ERROR);
    save.mockRejectedValueOnce(new TypeError("fetch"));
    await expect(choose()).rejects.toThrow(ERROR_MESSAGES.NETWORK_ERROR);
    save.mockResolvedValueOnce({ response: { status: 200 } });
    await expect(choose()).rejects.toThrow(ERROR_MESSAGES.OPERATION_FAILED);
  });

  it("a removal has no body", async () => {
    mocks.clubMembershipsControllerRemoveForMember.mockResolvedValue(
      ok(undefined, 204),
    );
    await expect(
      ClubMembershipApi.removeForMember(2026, "m"),
    ).resolves.toBeUndefined();
  });

  it("getMine: an older backend or an odd body offers nothing", async () => {
    const mine = mocks.clubMembershipsControllerGetMine;
    mine.mockResolvedValueOnce(ok([{ season: 2026 }]));
    await expect(ClubMembershipApi.getMine()).resolves.toHaveLength(1);
    mine.mockResolvedValueOnce(refused(404));
    await expect(ClubMembershipApi.getMine()).resolves.toEqual([]);
    mine.mockResolvedValueOnce(ok({}));
    await expect(ClubMembershipApi.getMine()).resolves.toEqual([]);
    mine.mockResolvedValueOnce(refused(500));
    await expect(ClubMembershipApi.getMine()).rejects.toThrow();
  });
});

import {
  competitionsControllerGetCheckInList,
  competitionsControllerGetCheckInListAsVolunteer,
} from "../../../api/generated";
import { CheckinListApi } from "../checkin-list-api";

jest.mock("../../../api/client", () => ({}));
jest.mock("../../../api/generated", () => ({
  competitionsControllerGetCheckInList: jest.fn(),
  competitionsControllerGetCheckInListAsVolunteer: jest.fn(),
}));

const asStaff = competitionsControllerGetCheckInList as jest.Mock;
const asVolunteer =
  competitionsControllerGetCheckInListAsVolunteer as jest.Mock;
const data = {
  paid: ["l1"],
  unpaid: [],
  generatedAt: "2026-12-26T07:00:00.000Z",
  expiresAt: "2026-12-26T23:00:00.000Z",
};

describe("CheckinListApi", () => {
  beforeEach(() => jest.clearAllMocks());

  it("reads the list with the account", async () => {
    asStaff.mockResolvedValue({ data });
    await expect(CheckinListApi.get("c1")).resolves.toBe(data);
    expect(asStaff).toHaveBeenCalledWith({ path: { id: "c1" } });
  });

  it("reads it with the volunteer link, kept out of the URL", async () => {
    asVolunteer.mockResolvedValue({ data });
    await expect(CheckinListApi.get("c1", "link")).resolves.toBe(data);
    expect(asVolunteer).toHaveBeenCalledWith({
      body: { competitionId: "c1", token: "link" },
    });
    expect(asStaff).not.toHaveBeenCalled();
  });

  it("has no list on a refusal, an empty body or no network", async () => {
    asStaff.mockResolvedValueOnce({ error: { statusCode: 404 } });
    await expect(CheckinListApi.get("c1")).resolves.toBeNull();
    asStaff.mockResolvedValueOnce({ data: {} });
    await expect(CheckinListApi.get("c1")).resolves.toBeNull();
    asStaff.mockRejectedValueOnce(new Error("offline"));
    await expect(CheckinListApi.get("c1")).resolves.toBeNull();
  });
});

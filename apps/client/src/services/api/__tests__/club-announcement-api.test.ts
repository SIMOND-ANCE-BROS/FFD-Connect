import * as sdk from "../../../api/generated";
import { ClubAnnouncementApi } from "../club-announcement-api";

jest.mock("../../../api/client", () => ({}));
jest.mock("../../../api/generated", () => ({
  clubAnnouncementsControllerList: jest.fn(),
  clubAnnouncementsControllerSend: jest.fn(),
}));

const mocks = sdk as unknown as Record<string, jest.Mock>;

describe("ClubAnnouncementApi (#646)", () => {
  it("asks for a page, and sends the message as written", async () => {
    const ok = { data: {}, response: { status: 200 } };
    mocks.clubAnnouncementsControllerList.mockResolvedValue(ok);
    mocks.clubAnnouncementsControllerSend.mockResolvedValue(ok);
    const body = { id: "a", title: "T", body: "B" };
    await ClubAnnouncementApi.list(20);
    await ClubAnnouncementApi.send(body);
    expect(mocks.clubAnnouncementsControllerList).toHaveBeenCalledWith({
      query: { skip: 20, take: 20 },
    });
    expect(mocks.clubAnnouncementsControllerSend).toHaveBeenCalledWith({
      body,
    });
  });
});

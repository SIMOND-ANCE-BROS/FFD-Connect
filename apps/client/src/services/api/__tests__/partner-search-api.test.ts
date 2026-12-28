import * as sdk from "../../../api/generated";
import { appendFile } from "../appendFile";
import { PartnerSearchApi } from "../partner-search-api";

jest.mock("../../../api/client", () => ({}));
jest.mock("../../../api/tokenStore", () => ({
  getAccessToken: () => Promise.resolve("token"),
}));
jest.mock("../appendFile", () => ({ appendFile: jest.fn() }));
jest.mock("../../../api/generated", () => ({
  partnerSearchControllerPhoto: jest.fn(),
  partnerSearchControllerSend: jest.fn(),
  partnerSearchControllerMessages: jest.fn(),
}));

const answer = (status: number, body: unknown) => ({
  ok: status < 400,
  status,
  json: () => Promise.resolve(body),
});

describe("PartnerSearchApi (#8)", () => {
  const fetchMock = jest.fn();
  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = fetchMock;
  });

  it("reads a photo as bytes, into a data address", async () => {
    jest.mocked(sdk.partnerSearchControllerPhoto).mockResolvedValue({
      data: new Uint8Array([255, 216, 255]).buffer,
      response: { status: 200 },
    } as never);
    expect(await PartnerSearchApi.getPhoto("p1")).toBe(
      "data:image/jpeg;base64,/9j/",
    );
    expect(sdk.partnerSearchControllerPhoto).toHaveBeenCalledWith({
      path: { id: "p1" },
      parseAs: "arrayBuffer",
    });
  });

  it("uploads a photo under the session's token", async () => {
    fetchMock.mockResolvedValue(answer(201, {}));
    await PartnerSearchApi.addPhoto("file:///a.jpg");
    expect(appendFile).toHaveBeenCalledWith(
      expect.anything(),
      "photo",
      "file:///a.jpg",
      "photo.jpg",
    );
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/partner-search/me/photos"),
      expect.objectContaining({ headers: { Authorization: "Bearer token" } }),
    );
  });

  it("gives the reason of a refused photo or message", async () => {
    fetchMock.mockResolvedValue(answer(409, { message: "Déjà 3 photos" }));
    await expect(PartnerSearchApi.addPhoto("file:///a.jpg")).rejects.toThrow(
      "Déjà 3 photos",
    );
    jest.mocked(sdk.partnerSearchControllerSend).mockResolvedValue({
      error: { message: "Cette discussion est terminée." },
      response: { status: 409 },
    } as never);
    await expect(PartnerSearchApi.send("m1", "Bonjour")).rejects.toThrow(
      "Cette discussion est terminée.",
    );
  });
});

import * as sdk from "../../../api/generated";
import { ERROR_MESSAGES } from "../../../constants/errorMessages";
import { LicenseClaimApi } from "../license-claim-api";

jest.mock("../../../api/client", () => ({}));
jest.mock("../../../api/generated", () => ({
  licenseClaimControllerGetMine: jest.fn(),
}));
jest.mock("../../../api/tokenStore", () => ({
  getAccessToken: jest.fn(() => Promise.resolve("tok")),
}));

const claim = { hasLicense: false, status: "PENDING" };

const answer = (status: number, body: unknown) => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: status < 400,
    status,
    json: () => Promise.resolve(body),
  });
};

describe("LicenseClaimApi (#987)", () => {
  it("reads where the proof stands", async () => {
    (sdk.licenseClaimControllerGetMine as jest.Mock).mockResolvedValue({
      data: claim,
      response: { status: 200 },
    });
    await expect(LicenseClaimApi.getMine()).resolves.toEqual(claim);
  });

  it("sends the number and the photo as a file part", async () => {
    answer(201, claim);
    const append = jest.spyOn(FormData.prototype, "append");

    await expect(
      LicenseClaimApi.submit("FFD-1", "file:///a.jpg"),
    ).resolves.toEqual(claim);

    expect(append).toHaveBeenCalledWith("licenseNumber", "FFD-1");
    expect(append).toHaveBeenCalledWith("document", {
      uri: "file:///a.jpg",
      type: "image/jpeg",
      name: "attestation.jpg",
    });
    const [url, init] = (global.fetch as jest.Mock).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(url).toMatch(/\/licenses\/claim$/);
    expect(init.headers).toEqual({ Authorization: "Bearer tok" });
  });

  it("shows the server's reason for a refusal", async () => {
    answer(404, { message: "Numéro de licence introuvable" });
    await expect(
      LicenseClaimApi.submit("FFD-1", "file:///a.jpg"),
    ).rejects.toThrow("Numéro de licence introuvable");
  });

  it("stays generic on a server failure or without network", async () => {
    answer(500, { message: "stack" });
    await expect(
      LicenseClaimApi.submit("FFD-1", "file:///a.jpg"),
    ).rejects.toThrow(ERROR_MESSAGES.OPERATION_FAILED);
    global.fetch = jest.fn().mockRejectedValue(new TypeError("network"));
    await expect(
      LicenseClaimApi.submit("FFD-1", "file:///a.jpg"),
    ).rejects.toThrow(ERROR_MESSAGES.NETWORK_ERROR);
  });
});

import { convertFormDataAsync } from "expo/src/winter/fetch/convertFormData";
// Jest runs with Node's FormData: the phone has React Native's, patched by Expo.
import PhoneFormData from "react-native/Libraries/Network/FormData";
import * as sdk from "../../../api/generated";
import { ERROR_MESSAGES } from "../../../constants/errorMessages";
import { LicenseClaimApi } from "../license-claim-api";

jest.mock("expo-file-system", () => ({
  File: class {
    name = "photo.jpg";
    type = "image/jpeg";
    bytes = () => Promise.resolve(new TextEncoder().encode("PHOTO"));
  },
}));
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
  const nodeFormData = global.FormData;
  beforeAll(() => {
    // jest-expo replaces the patch by an empty function.
    jest
      .requireActual<
        typeof import("expo/src/winter/FormData")
      >("expo/src/winter/FormData")
      .installFormDataPatch(PhoneFormData);
    global.FormData = PhoneFormData;
  });
  afterAll(() => {
    global.FormData = nodeFormData;
  });

  it("reads where the proof stands", async () => {
    (sdk.licenseClaimControllerGetMine as jest.Mock).mockResolvedValue({
      data: claim,
      response: { status: 200 },
    });
    await expect(LicenseClaimApi.getMine()).resolves.toEqual(claim);
  });

  it("sends the number and the photo as a file part", async () => {
    answer(201, claim);

    await expect(
      LicenseClaimApi.submit("FFD-1", "file:///a.jpg"),
    ).resolves.toEqual(claim);

    const [url, init] = (global.fetch as jest.Mock).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(url).toMatch(/\/licenses\/claim$/);
    expect(init.headers).toEqual({ Authorization: "Bearer tok" });
    // Through Expo's own conversion: it refuses `{ uri, type, name }` (#1244).
    const { body } = await convertFormDataAsync(init.body as FormData, "B");
    const sent = new TextDecoder().decode(body);
    expect(sent).toContain('name="licenseNumber"\r\n\r\nFFD-1');
    expect(sent).toContain(
      'name="document"; filename="photo.jpg"\r\ncontent-type: image/jpeg\r\n\r\nPHOTO',
    );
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

import {
  clubsControllerGetPartnerRequests,
  clubsControllerValidatePartnerRequest,
  partnerRequestControllerCancel,
  partnerRequestControllerCreate,
  partnerRequestControllerGetMine,
  partnerRequestControllerRespond,
} from "../../../api/generated";
import { ERROR_MESSAGES } from "../../../constants/errorMessages";
import {
  PARTNER_REQUEST_MESSAGES,
  PartnerRequestApi,
  PartnerRequestApiError,
  toPartnerRequestError,
} from "../partner-request-api";

jest.mock("../../../api/client", () => ({}));
jest.mock("../../../api/generated", () => ({
  clubsControllerGetPartnerRequests: jest.fn(),
  clubsControllerValidatePartnerRequest: jest.fn(),
  partnerRequestControllerCancel: jest.fn(),
  partnerRequestControllerCreate: jest.fn(),
  partnerRequestControllerGetMine: jest.fn(),
  partnerRequestControllerRespond: jest.fn(),
}));

const create = partnerRequestControllerCreate as jest.Mock;
const getMine = partnerRequestControllerGetMine as jest.Mock;
const respond = partnerRequestControllerRespond as jest.Mock;
const cancel = partnerRequestControllerCancel as jest.Mock;
const getClub = clubsControllerGetPartnerRequests as jest.Mock;
const validate = clubsControllerValidatePartnerRequest as jest.Mock;

const ok = (data: unknown, status = 200) => ({
  data,
  error: undefined,
  response: { status },
});
const ko = (status: number, error: unknown = { message: "x" }) => ({
  data: undefined,
  error,
  response: { status },
});

const created = {
  id: "r1",
  partnerLicenseNumber: "FFD-1",
  status: "PENDING_PARTNER",
  createdAt: "2026-12-01T10:00:00.000Z",
};

describe("PartnerRequestApi (#875)", () => {
  beforeEach(() => jest.clearAllMocks());

  describe("create", () => {
    it("sends the licence number and returns the request", async () => {
      create.mockResolvedValue(ok(created, 201));
      await expect(PartnerRequestApi.create("FFD-1")).resolves.toEqual(created);
      expect(create).toHaveBeenCalledWith({ body: { licenseNumber: "FFD-1" } });
    });

    it("shows the server's French message on a 400", async () => {
      create.mockResolvedValue(
        ko(400, {
          message: "Vous ne pouvez pas former un couple avec vous-même.",
        }),
      );
      await expect(PartnerRequestApi.create("FFD-1")).rejects.toMatchObject({
        message: "Vous ne pouvez pas former un couple avec vous-même.",
        status: 400,
      });
    });

    it("joins a validation message list", async () => {
      create.mockResolvedValue(
        ko(400, { message: ["Premier problème", "", "Second problème"] }),
      );
      await expect(PartnerRequestApi.create("x")).rejects.toThrow(
        "Premier problème\nSecond problème",
      );
    });

    it("explains a throttled request", async () => {
      create.mockResolvedValue(ko(429));
      await expect(PartnerRequestApi.create("x")).rejects.toThrow(
        PARTNER_REQUEST_MESSAGES.tooMany,
      );
    });

    it("falls back to a generic message", async () => {
      create.mockResolvedValue(ko(500, { message: "Internal server error" }));
      await expect(PartnerRequestApi.create("x")).rejects.toMatchObject({
        status: 500,
        message: ERROR_MESSAGES.OPERATION_FAILED,
      });
      create.mockResolvedValue({ data: undefined, error: undefined });
      await expect(PartnerRequestApi.create("x")).rejects.toBeInstanceOf(
        PartnerRequestApiError,
      );
      create.mockRejectedValue(new Error("offline"));
      await expect(PartnerRequestApi.create("x")).rejects.toThrow("connexion");
    });
  });

  describe("getMine", () => {
    it("returns both lists", async () => {
      const mine = { sent: [created], received: [] };
      getMine.mockResolvedValue(ok(mine));
      await expect(PartnerRequestApi.getMine()).resolves.toEqual(mine);
    });

    it("reads the store-review empty body and an older backend as empty", async () => {
      getMine.mockResolvedValue(ok({}));
      await expect(PartnerRequestApi.getMine()).resolves.toEqual({
        sent: [],
        received: [],
      });
      getMine.mockResolvedValue(ko(404));
      await expect(PartnerRequestApi.getMine()).resolves.toEqual({
        sent: [],
        received: [],
      });
    });

    it("throws on any other failure", async () => {
      getMine.mockResolvedValue(ko(500));
      await expect(PartnerRequestApi.getMine()).rejects.toMatchObject({
        status: 500,
      });
      getMine.mockRejectedValue(new Error("network"));
      await expect(PartnerRequestApi.getMine()).rejects.toMatchObject({
        status: undefined,
      });
    });
  });

  it("answers a received request", async () => {
    respond.mockResolvedValue(ok({ id: "r1", status: "PENDING_CLUB" }));
    await expect(PartnerRequestApi.respond("r1", true)).resolves.toEqual({
      id: "r1",
      status: "PENDING_CLUB",
    });
    expect(respond).toHaveBeenCalledWith({
      path: { id: "r1" },
      body: { accepted: true },
    });
  });

  it("shows the already-handled message on a 409", async () => {
    respond.mockResolvedValue(
      ko(409, { message: "Cette demande a déjà été traitée." }),
    );
    await expect(PartnerRequestApi.respond("r1", false)).rejects.toThrow(
      "Cette demande a déjà été traitée.",
    );
  });

  it("cancels a sent request", async () => {
    cancel.mockResolvedValue(ok({ id: "r1", status: "CANCELLED" }));
    await expect(PartnerRequestApi.cancel("r1")).resolves.toEqual({
      id: "r1",
      status: "CANCELLED",
    });
    expect(cancel).toHaveBeenCalledWith({ path: { id: "r1" } });
  });

  describe("club side", () => {
    it("lists the requests to validate, empty when unreadable", async () => {
      getClub.mockResolvedValue(ok([{ id: "r1" }]));
      await expect(PartnerRequestApi.getClubRequests()).resolves.toEqual([
        { id: "r1" },
      ]);
      getClub.mockResolvedValue(ok({}));
      await expect(PartnerRequestApi.getClubRequests()).resolves.toEqual([]);
      getClub.mockResolvedValue(ko(404));
      await expect(PartnerRequestApi.getClubRequests()).resolves.toEqual([]);
    });

    it("validates or refuses a request", async () => {
      const res = {
        id: "r1",
        status: "ACCEPTED",
        partnershipId: "p1",
        partnershipStatus: "ACTIVE",
      };
      validate.mockResolvedValue(ok(res));
      await expect(PartnerRequestApi.validate("r1", true)).resolves.toEqual(
        res,
      );
      expect(validate).toHaveBeenCalledWith({
        path: { id: "r1" },
        body: { accepted: true },
      });
    });
  });

  it("builds errors with their status", () => {
    expect(toPartnerRequestError(403, { message: "Interdit" })).toMatchObject({
      message: "Interdit",
      status: 403,
      name: "PartnerRequestApiError",
    });
    expect(toPartnerRequestError(400, null, "fallback").message).toBe(
      "fallback",
    );
  });
});

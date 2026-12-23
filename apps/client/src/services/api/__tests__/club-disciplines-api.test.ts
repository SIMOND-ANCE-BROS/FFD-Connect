import {
  clubDisciplinesControllerGetMyClubDisciplines,
  clubDisciplinesControllerSetMyClubDisciplines,
  disciplinesControllerGetCatalog,
  myCapabilitiesControllerGetMyCapabilities,
} from "../../../api/generated";
import { ERROR_MESSAGES } from "../../../constants/errorMessages";
import { ClubDisciplinesApi } from "../club-disciplines-api";

jest.mock("../../../api/client", () => ({}));
jest.mock("../../../api/generated", () => ({
  clubDisciplinesControllerGetMyClubDisciplines: jest.fn(),
  clubDisciplinesControllerSetMyClubDisciplines: jest.fn(),
  disciplinesControllerGetCatalog: jest.fn(),
  myCapabilitiesControllerGetMyCapabilities: jest.fn(),
}));

const getMine = clubDisciplinesControllerGetMyClubDisciplines as jest.Mock;
const setMine = clubDisciplinesControllerSetMyClubDisciplines as jest.Mock;
const getCatalog = disciplinesControllerGetCatalog as jest.Mock;

const getCapabilities = myCapabilitiesControllerGetMyCapabilities as jest.Mock;

const stored = { disciplines: [], capabilities: ["COUPLE"], declared: true };
const ok = (data: unknown) => ({ data, response: { status: 200 } });
const ko = (status: number, message: unknown = "Refus") => ({
  error: { message },
  response: { status },
});

describe("ClubDisciplinesApi (#1025)", () => {
  it("reads the club's list", async () => {
    getMine.mockResolvedValue(ok(stored));
    await expect(ClubDisciplinesApi.getMine()).resolves.toEqual(stored);
  });

  it("answers null for an older backend and the store-review account", async () => {
    getMine.mockResolvedValue(ko(404));
    await expect(ClubDisciplinesApi.getMine()).resolves.toBeNull();
    getMine.mockResolvedValue(ok({}));
    await expect(ClubDisciplinesApi.getMine()).resolves.toBeNull();
  });

  it("fails on a server error", async () => {
    getMine.mockResolvedValue(ko(500));
    await expect(ClubDisciplinesApi.getMine()).rejects.toThrow(
      ERROR_MESSAGES.LOADING_FAILED,
    );
    getCatalog.mockResolvedValue(ko(500));
    await expect(ClubDisciplinesApi.getCatalog()).rejects.toThrow(
      ERROR_MESSAGES.LOADING_FAILED,
    );
  });

  it("reads the catalog, empty when the body has no domains", async () => {
    getCatalog.mockResolvedValue(ok({ domains: [{ code: "A" }] }));
    await expect(ClubDisciplinesApi.getCatalog()).resolves.toEqual([
      { code: "A" },
    ]);
    getCatalog.mockResolvedValue(ok({}));
    await expect(ClubDisciplinesApi.getCatalog()).resolves.toEqual([]);
  });

  it("reads the known capabilities, null when the server cannot tell", async () => {
    getCapabilities.mockResolvedValue(ok({ capabilities: ["COUPLE", "NEW"] }));
    await expect(ClubDisciplinesApi.getMyCapabilities()).resolves.toEqual([
      "COUPLE",
    ]);
    getCapabilities.mockResolvedValue(ok({}));
    await expect(ClubDisciplinesApi.getMyCapabilities()).resolves.toBeNull();
    getCapabilities.mockResolvedValue(ko(404));
    await expect(ClubDisciplinesApi.getMyCapabilities()).resolves.toBeNull();
    getCapabilities.mockResolvedValue(ko(500));
    await expect(ClubDisciplinesApi.getMyCapabilities()).rejects.toThrow(
      ERROR_MESSAGES.LOADING_FAILED,
    );
  });

  it("sends the whole list and returns the stored one", async () => {
    setMine.mockResolvedValue(ok(stored));
    await expect(ClubDisciplinesApi.setMine(["LATIN"])).resolves.toEqual(
      stored,
    );
    expect(setMine).toHaveBeenCalledWith({
      body: { disciplineCodes: ["LATIN"] },
    });
  });

  it.each([
    [400, "Discipline inconnue", "Discipline inconnue"],
    [400, ["a", "b"], "a\nb"],
    [500, "stack", ERROR_MESSAGES.OPERATION_FAILED],
  ])("explains a refused save (%p)", async (status, body, shown) => {
    setMine.mockResolvedValue(ko(status, body));
    await expect(ClubDisciplinesApi.setMine(["X"])).rejects.toThrow(shown);
  });

  it("explains a network failure", async () => {
    setMine.mockRejectedValue(new Error("offline"));
    await expect(ClubDisciplinesApi.setMine(["X"])).rejects.toThrow(
      ERROR_MESSAGES.NETWORK_ERROR,
    );
  });
});

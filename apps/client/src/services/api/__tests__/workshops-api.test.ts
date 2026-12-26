import { workshopsControllerFindUpcoming } from "../../../api/generated";
import { ERROR_MESSAGES } from "../../../constants/errorMessages";
import { WorkshopsApi } from "../workshops-api";

jest.mock("../../../api/client", () => ({}));
jest.mock("../../../api/generated", () => ({
  workshopsControllerFindUpcoming: jest.fn(),
}));

const findUpcoming = workshopsControllerFindUpcoming as jest.Mock;

describe("WorkshopsApi", () => {
  it("reads the upcoming workshops", async () => {
    const data = [{ id: "w1" }];
    findUpcoming.mockResolvedValue({ data });
    await expect(WorkshopsApi.getUpcoming()).resolves.toBe(data);
  });

  it.each([{ error: { message: "x" } }, { data: {} }, {}])(
    "fails on an error or an unknown body",
    async (answer) => {
      findUpcoming.mockResolvedValue(answer);
      await expect(WorkshopsApi.getUpcoming()).rejects.toThrow(
        ERROR_MESSAGES.LOADING_FAILED,
      );
    },
  );
});

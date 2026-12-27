import { federalEventsControllerFindUpcoming } from "../../../api/generated";
import { ERROR_MESSAGES } from "../../../constants/errorMessages";
import { FederalEventsApi } from "../federal-events-api";

jest.mock("../../../api/client", () => ({}));
jest.mock("../../../api/generated", () => ({
  federalEventsControllerFindUpcoming: jest.fn(),
}));

const findUpcoming = federalEventsControllerFindUpcoming as jest.Mock;

describe("FederalEventsApi", () => {
  it("reads the upcoming events", async () => {
    const data = [{ id: "e1" }];
    findUpcoming.mockResolvedValue({ data });
    await expect(FederalEventsApi.getUpcoming()).resolves.toBe(data);
  });

  it.each([{ error: { message: "x" } }, { data: {} }, {}])(
    "fails on an error or an unknown body",
    async (answer) => {
      findUpcoming.mockResolvedValue(answer);
      await expect(FederalEventsApi.getUpcoming()).rejects.toThrow(
        ERROR_MESSAGES.LOADING_FAILED,
      );
    },
  );
});

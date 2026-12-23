import {
  wdsfEventsControllerGetEvent,
  wdsfEventsControllerGetEvents,
  wdsfEventsControllerGetResults,
} from "../../../api/generated";
import { ERROR_MESSAGES } from "../../../constants/errorMessages";
import { WdsfEventsApi } from "../wdsf-events-api";

jest.mock("../../../api/client", () => ({}));
jest.mock("../../../api/generated", () => ({
  wdsfEventsControllerGetEvent: jest.fn(),
  wdsfEventsControllerGetEvents: jest.fn(),
  wdsfEventsControllerGetResults: jest.fn(),
}));

const getEvents = wdsfEventsControllerGetEvents as jest.Mock;
const getEvent = wdsfEventsControllerGetEvent as jest.Mock;
const getResults = wdsfEventsControllerGetResults as jest.Mock;

describe("WdsfEventsApi", () => {
  it("reads the calendar, an event and a ranking", async () => {
    const data = { state: "READY" };
    for (const mock of [getEvents, getEvent, getResults]) {
      mock.mockResolvedValue({ data });
    }
    await expect(WdsfEventsApi.getEvents("past")).resolves.toBe(data);
    await expect(WdsfEventsApi.getEvent("8805")).resolves.toBe(data);
    await expect(WdsfEventsApi.getResults(7)).resolves.toBe(data);
    expect(getEvents).toHaveBeenCalledWith({ query: { period: "past" } });
    expect(getEvent).toHaveBeenCalledWith({ path: { id: "8805" } });
    expect(getResults).toHaveBeenCalledWith({ path: { id: 7 } });
  });

  it.each([{ error: { message: "x" } }, { data: {} }, {}])(
    "fails on an error or an unknown body",
    async (answer) => {
      getEvents.mockResolvedValue(answer);
      await expect(WdsfEventsApi.getEvents("upcoming")).rejects.toThrow(
        ERROR_MESSAGES.LOADING_FAILED,
      );
    },
  );
});

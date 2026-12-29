import {
  notificationsControllerDeleteAllMyNotifications,
  notificationsControllerDeleteMyNotification,
  notificationsControllerGetMyPreferences,
  notificationsControllerUpdateMyPreference,
} from "../../../api/generated";
import { SessionChangedError } from "../../../api/tokenStoreErrors";
import { ERROR_MESSAGES } from "../../../constants/errorMessages";
import { getHttpErrorInfo } from "../../../utils/httpErrorInfo";
import { NotificationApi } from "../notification-api";

jest.mock("../../../api/generated", () => ({
  notificationsControllerDeleteAllMyNotifications: jest.fn(),
  notificationsControllerDeleteMyNotification: jest.fn(),
  notificationsControllerGetMyPreferences: jest.fn(),
  notificationsControllerUpdateMyPreference: jest.fn(),
}));

const failure = async (call: Promise<unknown>): Promise<Error> =>
  call.then(
    () => {
      throw new Error("the call should have failed");
    },
    (error: Error) => error,
  );

describe("NotificationApi failures (#1520)", () => {
  // The logger tells a refusal or a phone without network from a bug with it.
  it.each([
    ["a refusal", 401, 401],
    ["a server failure", 500, 500],
    ["no answer", undefined, undefined],
  ])("keeps the status of %s", async (_name, status, expected) => {
    jest.mocked(notificationsControllerGetMyPreferences).mockResolvedValue({
      error: { message: "refused" },
      response: status === undefined ? undefined : { status },
    } as never);

    const error = await failure(NotificationApi.getPreferences());

    expect(error.message).toBe(ERROR_MESSAGES.LOADING_FAILED);
    expect(getHttpErrorInfo(error)).toMatchObject({ status: expected });
  });

  it.each([
    [
      "updatePreference",
      notificationsControllerUpdateMyPreference,
      () => NotificationApi.updatePreference("results_published", true),
    ],
    [
      "deleteNotification",
      notificationsControllerDeleteMyNotification,
      () => NotificationApi.deleteNotification("n1"),
    ],
    [
      "deleteAllNotifications",
      notificationsControllerDeleteAllMyNotifications,
      () => NotificationApi.deleteAllNotifications(),
    ],
  ])("%s keeps the status too", async (_name, controller, call) => {
    (controller as unknown as jest.Mock).mockResolvedValue({
      error: { message: "refused" },
      response: { status: 503 },
    });

    const error = await failure(call());

    expect(error.message).toBe(ERROR_MESSAGES.OPERATION_FAILED);
    expect(getHttpErrorInfo(error)).toMatchObject({ status: 503 });
  });

  it("lets through a request dropped by the session guard", async () => {
    const dropped = new SessionChangedError();
    jest
      .mocked(notificationsControllerGetMyPreferences)
      .mockResolvedValue({ error: dropped } as never);

    expect(await failure(NotificationApi.getPreferences())).toBe(dropped);
  });
});

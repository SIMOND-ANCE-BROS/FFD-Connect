/**
 * Restore key of the current session (#1557): created in the background,
 * deleted with the session, never at the cost of a login or a logout.
 */
const mockNative = {
  isSupported: true,
  isRegistered: jest.fn(() => false),
  markRegistered: jest.fn(),
  create: jest.fn(),
  get: jest.fn(),
  clear: jest.fn(),
};
jest.mock("../../../../../modules/restore-credentials", () => ({
  __esModule: true,
  get default() {
    return mockNative;
  },
}));
const mockOptions = jest.fn();
const mockRegister = jest.fn();
jest.mock("../../../../api/generated", () => ({
  restoreKeyControllerOptions: () => mockOptions() as unknown,
  restoreKeyControllerRegister: (o: unknown) => mockRegister(o) as unknown,
}));
const mockRefresh = jest.fn();
jest.mock("../../../../api/sessionRefresh", () => ({
  refreshSession: () => mockRefresh() as unknown,
}));
jest.mock("../../../../api/tokenStore", () => ({
  getTokens: () => Promise.resolve({ refreshToken: "refresh-1" }),
}));
const mockForget = jest.fn();
jest.mock("../refreshTokenRevocation", () => ({
  forgetRestoreKeyInBackground: (t: unknown) => mockForget(t) as unknown,
}));
jest.mock("../../../../utils/logger", () => ({
  createLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }),
}));

import { runSessionEndCleanups } from "../../../../services/sessionCleanup";
import {
  clearRestoreKey,
  ensureRestoreKey,
  supportsRestoreKey,
} from "../restoreKey";

beforeEach(() => {
  jest.clearAllMocks();
  mockNative.isSupported = true;
  mockNative.isRegistered.mockReturnValue(false);
  mockNative.create.mockResolvedValue("signed");
  mockNative.clear.mockResolvedValue(undefined);
  mockOptions.mockResolvedValue({ data: { options: "{}" } });
  mockRegister.mockResolvedValue({});
});

describe("ensureRestoreKey", () => {
  it("creates the key and registers it for the current session", async () => {
    await ensureRestoreKey();

    expect(mockNative.create).toHaveBeenCalledWith("{}");
    expect(mockRegister).toHaveBeenCalledWith({
      body: { refresh_token: "refresh-1", response: "signed" },
    });
    expect(mockNative.markRegistered).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["already registered", () => mockNative.isRegistered.mockReturnValue(true)],
    ["before Android 9", () => (mockNative.isSupported = false)],
  ])("does nothing when %s", async (_, arrange) => {
    arrange();
    await ensureRestoreKey();
    expect(mockOptions).not.toHaveBeenCalled();
  });

  it("creates a single key for two calls at once", async () => {
    await Promise.all([ensureRestoreKey(), ensureRestoreKey()]);
    expect(mockNative.create).toHaveBeenCalledTimes(1);
  });

  it("refreshes an expired session, then asks again", async () => {
    mockOptions.mockResolvedValueOnce({ response: { status: 401 } });
    mockRefresh.mockResolvedValue("new-token");
    await ensureRestoreKey();
    expect(mockOptions).toHaveBeenCalledTimes(2);
    expect(mockNative.markRegistered).toHaveBeenCalled();
  });

  it("leaves the phone alone when the server has the feature off", async () => {
    mockOptions.mockResolvedValue({ response: { status: 404 }, error: {} });
    await ensureRestoreKey();
    expect(mockNative.create).not.toHaveBeenCalled();
  });

  it("is not marked as registered when the server refuses the key", async () => {
    mockRegister.mockResolvedValue({ error: { statusCode: 409 } });
    await ensureRestoreKey();
    expect(mockNative.markRegistered).not.toHaveBeenCalled();
  });

  it("never throws, and a later call tries again", async () => {
    mockNative.create.mockRejectedValueOnce(new Error("no Play services"));
    await expect(ensureRestoreKey()).resolves.toBeUndefined();
    await ensureRestoreKey();
    expect(mockNative.markRegistered).toHaveBeenCalledTimes(1);
  });

  it("does not register a key whose session ended meanwhile", async () => {
    mockNative.create.mockImplementation(async () => {
      await clearRestoreKey();
      return "signed";
    });
    await ensureRestoreKey();
    expect(mockRegister).not.toHaveBeenCalled();
  });

  it("takes back a key registered while the session was ending", async () => {
    mockRegister.mockImplementation(async () => {
      await clearRestoreKey();
      return {};
    });
    await ensureRestoreKey();
    expect(mockForget).toHaveBeenCalledWith("refresh-1");
    expect(mockNative.markRegistered).not.toHaveBeenCalled();
  });
});

describe("a session ending during the creation", () => {
  it("does not refresh a session locked for biometrics meanwhile", async () => {
    mockOptions.mockImplementationOnce(async () => {
      await clearRestoreKey();
      return { response: { status: 401 } };
    });
    await ensureRestoreKey();
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it("takes the key back even when the answer is an error", async () => {
    mockRegister.mockImplementation(async () => {
      await clearRestoreKey();
      return { error: {} };
    });
    await ensureRestoreKey();
    expect(mockForget).toHaveBeenCalledWith("refresh-1");
  });

  it("starts again for the account that signed in since", async () => {
    mockNative.create.mockImplementationOnce(async () => {
      await clearRestoreKey();
      void ensureRestoreKey();
      return "signed for the previous account";
    });
    await ensureRestoreKey();
    expect(mockRegister).toHaveBeenCalledTimes(1);
    expect(mockNative.markRegistered).toHaveBeenCalledTimes(1);
  });
});

describe("clearRestoreKey", () => {
  it("runs at every end of a session", async () => {
    await runSessionEndCleanups();
    expect(mockNative.clear).toHaveBeenCalledTimes(1);
  });

  it("never holds a logout back", async () => {
    jest.useFakeTimers();
    mockNative.clear.mockReturnValue(new Promise(() => undefined));
    const done = clearRestoreKey();
    await jest.advanceTimersByTimeAsync(3_000);
    await expect(done).resolves.toBeUndefined();
    jest.useRealTimers();
  });
});

it("tells whether this phone may have a key", () => {
  expect(supportsRestoreKey()).toBe(true);
  mockNative.isSupported = false;
  expect(supportsRestoreKey()).toBe(false);
});

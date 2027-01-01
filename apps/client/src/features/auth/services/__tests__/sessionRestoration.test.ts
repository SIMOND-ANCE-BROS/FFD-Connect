/** First launch on a new Android phone (#1557). */
const mockNative = {
  isRegistered: jest.fn(() => false),
  get: jest.fn(),
};
let mockSupported = true;
const mockClear = jest.fn(() => Promise.resolve());
jest.mock("../restoreKey", () => ({
  restoreCredentials: () => (mockSupported ? mockNative : null),
  clearRestoreKey: () => mockClear(),
  withDeadline: (work: unknown) => work,
}));
const mockOptions = jest.fn();
const mockSession = jest.fn();
jest.mock("../../../../api/generated", () => ({
  restoreKeyControllerSessionOptions: () => mockOptions() as unknown,
  restoreKeyControllerSession: (o: unknown) => mockSession(o) as unknown,
}));
jest.mock("../../../../api/generated/client", () => ({
  createClient: () => "own client",
}));
const mockGetTokens = jest.fn();
jest.mock("../../../../api/tokenStore", () => ({
  getTokens: () => mockGetTokens() as unknown,
}));
const mockCleanups = jest.fn(() => Promise.resolve());
jest.mock("../../../../services/sessionCleanup", () => ({
  runSessionEndCleanups: () => mockCleanups(),
}));
jest.mock("../../../license/utils/licenseSnapshot", () => ({
  clearLicenseSnapshot: jest.fn(() => Promise.resolve()),
}));
const mockAuth = {
  getAuthConfig: jest.fn(),
  saveAuthConfig: jest.fn((_: unknown) => Promise.resolve()),
  openSession: jest.fn((_: unknown) => Promise.resolve()),
};
jest.mock("../../../../utils/backendWake", () => ({ rawFetch: () => fetch }));
jest.mock("../AuthService", () => ({
  get AuthService() {
    return mockAuth;
  },
}));
jest.mock("../../../../utils/logger", () => ({
  createLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }),
}));

import { restoreSessionAtLaunch } from "../sessionRestoration";

const login = { access_token: "a", refresh_token: "r", user: { id: "u1" } };

beforeEach(() => {
  jest.clearAllMocks();
  mockSupported = true;
  mockNative.isRegistered.mockReturnValue(false);
  mockNative.get.mockResolvedValue("signed");
  mockGetTokens.mockResolvedValue({});
  mockAuth.getAuthConfig.mockResolvedValue({ isLoggedIn: false });
  mockOptions.mockResolvedValue({ data: { options: "from the server" } });
  mockSession.mockResolvedValue({ data: login });
});

it("signs the user in with the key of the old phone", async () => {
  await restoreSessionAtLaunch();
  expect(mockNative.get).toHaveBeenLastCalledWith("from the server");
  expect(mockSession).toHaveBeenCalledWith(
    expect.objectContaining({
      client: "own client",
      body: { response: "signed" },
    }),
  );
  expect(mockAuth.openSession).toHaveBeenCalledWith(login);
  expect(mockAuth.saveAuthConfig).not.toHaveBeenCalled();
});

it("sends nothing to the server when the phone has no key", async () => {
  mockNative.get.mockResolvedValue(null);
  await restoreSessionAtLaunch();
  expect(mockOptions).not.toHaveBeenCalled();
});

it("asks the phone with a well-formed request first", async () => {
  await restoreSessionAtLaunch();
  const asked = JSON.parse(
    (mockNative.get.mock.calls as string[][])[0][0],
  ) as Record<string, string>;
  expect(asked.rpId).toBe("ffd.gabin-simond.fr");
  expect(asked.challenge).toHaveLength(43);
});

it.each([
  [
    "a session is open",
    () => mockGetTokens.mockResolvedValue({ authToken: "t" }),
  ],
  [
    "the tokens are unreadable",
    () => mockGetTokens.mockRejectedValue(new Error("locked")),
  ],
  [
    "the key was made on this phone",
    () => mockNative.isRegistered.mockReturnValue(true),
  ],
  ["the phone does not support it", () => (mockSupported = false)],
  [
    "a support access was interrupted",
    () =>
      mockAuth.getAuthConfig.mockResolvedValue({
        isLoggedIn: true,
        impersonating: true,
      }),
  ],
  [
    "a guest is browsing",
    () =>
      mockAuth.getAuthConfig.mockResolvedValue({
        isLoggedIn: true,
        isGuest: true,
      }),
  ],
])("changes nothing when %s", async (_, arrange) => {
  arrange();
  await restoreSessionAtLaunch();
  expect(mockNative.get).not.toHaveBeenCalled();
  expect(mockAuth.openSession).not.toHaveBeenCalled();
  expect(mockAuth.saveAuthConfig).not.toHaveBeenCalled();
});

it("tries once more with a new challenge after a 400", async () => {
  mockSession.mockResolvedValueOnce({ response: { status: 400 } });
  await restoreSessionAtLaunch();
  expect(mockOptions).toHaveBeenCalledTimes(2);
  expect(mockAuth.openSession).toHaveBeenCalledTimes(1);
});

it("gives up after the second 400", async () => {
  mockSession.mockResolvedValue({ response: { status: 400 } });
  await restoreSessionAtLaunch();
  expect(mockSession).toHaveBeenCalledTimes(2);
  expect(mockClear).not.toHaveBeenCalled();
});

it("erases a key whose session is over", async () => {
  mockSession.mockResolvedValue({ response: { status: 401 } });
  await restoreSessionAtLaunch();
  expect(mockClear).toHaveBeenCalledTimes(1);
  expect(mockAuth.openSession).not.toHaveBeenCalled();
});

it("keeps the key and opens the login screen without network", async () => {
  mockOptions.mockRejectedValue(new Error("Network request failed"));
  await expect(restoreSessionAtLaunch()).resolves.toBeUndefined();
  expect(mockClear).not.toHaveBeenCalled();
});

it("keeps the key of a backed-up sign-in that could not be used yet", async () => {
  mockOptions.mockRejectedValue(new Error("Network request failed"));
  mockAuth.getAuthConfig.mockResolvedValue({ isLoggedIn: true });
  await restoreSessionAtLaunch();
  expect(mockAuth.saveAuthConfig).toHaveBeenCalledWith(
    expect.objectContaining({ isLoggedIn: false }),
  );
  // The cleanups delete the key.
  expect(mockCleanups).not.toHaveBeenCalled();
});

it("signs out preferences a phone backup brought back alone", async () => {
  mockSupported = false;
  mockAuth.getAuthConfig.mockResolvedValue({
    isLoggedIn: true,
    username: "dancer@example.test",
    appTheme: "dark",
  });
  await restoreSessionAtLaunch();
  expect(mockAuth.saveAuthConfig).toHaveBeenCalledWith(
    expect.objectContaining({ isLoggedIn: false, appTheme: "dark" }),
  );
  expect(mockCleanups).toHaveBeenCalledTimes(1);
});

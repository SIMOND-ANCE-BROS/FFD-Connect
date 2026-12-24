/**
 * #893 / #902 — a request started under one identity never goes out (again)
 * under another. Every retry/replay of the axios instance (wake, 401, 429,
 * network/5xx) re-reads the token; after a login, a logout, an expired
 * session or either end of a support access, it must be cancelled instead,
 * and never fall back to the offline queue.
 */
import axios, {
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from "axios";

import api from "../api";
import { submitRegistrationAction } from "../../features/competitions/services/registrationQueue";
import { enqueueMutation } from "../offlineQueueStorage";
import { sessionConfig } from "../../utils/sessionGeneration";

jest.mock("../../config", () => ({
  BACKEND_URL: "http://test.local",
  API_TIMEOUT_MS: 30000,
  API_RETRY_MAX_RETRIES: 2,
  API_RETRY_INITIAL_DELAY_MS: 1,
}));

jest.mock("../../utils/logger", () => ({
  createLogger: () => ({ error: jest.fn(), warn: jest.fn(), info: jest.fn() }),
}));

const mockWakeBackend = jest.fn<Promise<boolean>, []>();
jest.mock("../../utils/backendWake", () => ({
  wakeBackend: () => mockWakeBackend(),
  awaitBackendForWrite: () => Promise.resolve(),
  noteBackendAnswer: jest.fn(),
}));

const mockRefreshSession = jest.fn<Promise<string | null>, []>();
jest.mock("../../api/sessionRefresh", () => ({
  refreshSession: () => mockRefreshSession(),
}));

let mockGeneration = 0;
const mockGetAccessToken = jest.fn<Promise<string | undefined>, []>();
jest.mock("../../api/tokenStore", () => ({
  getAccessToken: () => mockGetAccessToken(),
  getSessionGeneration: () => mockGeneration,
  getSessionOwner: async () => (mockGeneration === 0 ? "user-a" : "user-b"),
}));

const mockNetInfoFetch = jest.fn();
jest.mock("@react-native-community/netinfo", () => ({
  __esModule: true,
  default: { fetch: () => mockNetInfoFetch() as unknown },
}));

jest.mock("../offlineQueueStorage", () => ({
  enqueueMutation: jest.fn(async () => "enqueued"),
}));

/** The admin starts a support access on B (or anyone logs in/out). */
function identityChanges(): void {
  mockGeneration += 2;
}

/** An identity change starts (odd generation) — not finished yet. */
function identityChangeStarts(): void {
  mockGeneration += 1;
}

function failWith(
  config: InternalAxiosRequestConfig,
  status?: number,
  headers: Record<string, string> = {},
): Promise<never> {
  return Promise.reject(
    Object.assign(new Error(status ? `HTTP ${status}` : "Network Error"), {
      isAxiosError: true,
      config,
      response: status ? { status, headers, data: {}, config } : undefined,
    }),
  );
}

const ok = (config: InternalAxiosRequestConfig): AxiosResponse => ({
  data: { ok: true },
  status: 200,
  statusText: "OK",
  headers: {},
  config,
});

let adapter: jest.Mock<Promise<AxiosResponse>, [InternalAxiosRequestConfig]>;
const originalAdapter = api.defaults.adapter;

/** Authorization headers the backend actually received, in order. */
const sentTokens = () =>
  adapter.mock.calls.map(([config]) => config.headers.Authorization as unknown);

async function expectCancelled(request: Promise<unknown>): Promise<void> {
  const error: unknown = await request.catch((e: unknown) => e);
  expect(axios.isCancel(error)).toBe(true);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockGeneration = 0;
  // Token of whoever the app currently speaks for.
  mockGetAccessToken.mockImplementation(async () =>
    mockGeneration === 0 ? "token-A" : "token-B",
  );
  mockNetInfoFetch.mockResolvedValue({
    isConnected: true,
    isInternetReachable: true,
  });
  mockWakeBackend.mockResolvedValue(false);
  mockRefreshSession.mockResolvedValue(null);
  adapter = jest.fn((config: InternalAxiosRequestConfig) =>
    Promise.resolve(ok(config)),
  );
  api.defaults.adapter = adapter;
});

afterAll(() => {
  api.defaults.adapter = originalAdapter;
});

describe("retries never cross an identity change (#893)", () => {
  it("wake replay: cancelled when the identity changed during the wake", async () => {
    adapter.mockImplementationOnce((config) => failWith(config));
    mockWakeBackend.mockImplementation(async () => {
      identityChanges();
      return true;
    });

    await expectCancelled(api.post("/competitions/c1/register", {}));

    expect(sentTokens()).toEqual(["Bearer token-A"]);
  });

  it("wake replay: still sent when the identity did not change", async () => {
    adapter.mockImplementationOnce((config) => failWith(config, 503));
    mockWakeBackend.mockResolvedValue(true);

    await expect(api.get("/tracks")).resolves.toMatchObject({ status: 200 });

    expect(sentTokens()).toEqual(["Bearer token-A", "Bearer token-A"]);
  });

  it("401 replay: cancelled when the identity changed during the refresh", async () => {
    adapter.mockImplementationOnce((config) => failWith(config, 401));
    mockRefreshSession.mockImplementation(async () => {
      identityChanges();
      return "token-B";
    });

    await expectCancelled(api.post("/competitions/c1/register", {}));

    expect(adapter).toHaveBeenCalledTimes(1);
  });

  it("429 retry: cancelled when the identity changed during Retry-After", async () => {
    adapter.mockImplementationOnce((config) => {
      identityChanges();
      return failWith(config, 429, { "retry-after": "0" });
    });

    await expectCancelled(api.post("/competitions/c1/register", {}));

    expect(adapter).toHaveBeenCalledTimes(1);
  });

  it("network retry: cancelled, and not retried again", async () => {
    adapter.mockImplementationOnce((config) => failWith(config));
    // The wake declines (disabled), but the identity changed meanwhile.
    mockWakeBackend.mockImplementation(async () => {
      identityChanges();
      return false;
    });

    await expectCancelled(api.post("/competitions/c1/register", {}));

    expect(adapter).toHaveBeenCalledTimes(1);
  });

  it("5xx retry: cancelled, and not retried again", async () => {
    adapter.mockImplementationOnce((config) => {
      identityChanges();
      return failWith(config, 500);
    });

    await expectCancelled(api.post("/competitions/c1/register", {}));

    expect(adapter).toHaveBeenCalledTimes(1);
  });

  it("first dispatch: a token read straddling a switch is never sent", async () => {
    mockGetAccessToken.mockImplementationOnce(async () => {
      identityChanges();
      return "token-B";
    });

    await expectCancelled(api.get("/users/me"));

    expect(adapter).not.toHaveBeenCalled();
    expect(mockWakeBackend).not.toHaveBeenCalled();
  });

  it("a new request after the switch goes out normally, as the new identity", async () => {
    identityChanges();

    await api.get("/users/me");

    expect(sentTokens()).toEqual(["Bearer token-B"]);
  });
});

describe("offline-queue fallback (#893)", () => {
  it("a registration cancelled by an identity change is not queued for replay", async () => {
    adapter.mockImplementationOnce((config) => failWith(config));
    mockWakeBackend.mockImplementation(async () => {
      identityChanges();
      return true;
    });

    const outcome = submitRegistrationAction(
      "register",
      { competitionId: "c1", eventId: "e1", partnerName: "A's partner" },
      () => api.post("/competitions/c1/register", { eventId: "e1" }),
      [],
    );

    await expectCancelled(outcome);
    expect(enqueueMutation).not.toHaveBeenCalled();
  });

  it("a plain network error is still queued (control)", async () => {
    adapter.mockImplementation((config) => failWith(config));

    const outcome = await submitRegistrationAction(
      "register",
      { competitionId: "c1", eventId: "e1" },
      () => api.post("/competitions/c1/register", { eventId: "e1" }),
      [],
    );

    expect(outcome).toEqual({ status: "queued" });
    expect(enqueueMutation).toHaveBeenCalledTimes(1);
    // Marked with its account, and re-checked under the queue lock (#902).
    const [input, isCurrent] = (enqueueMutation as jest.Mock).mock.calls[0] as [
      { owner?: string | null },
      () => boolean,
    ];
    expect(input.owner).toBe("user-a");
    expect(isCurrent()).toBe(true);
    identityChanges();
    expect(isCurrent()).toBe(false);
  });

  it("a network error landing after an identity change is not queued (#902)", async () => {
    const startedIn = mockGeneration;
    const send = async () => {
      identityChanges();
      throw Object.assign(new Error("Network Error"), { isAxiosError: true });
    };

    await expect(
      submitRegistrationAction(
        "register",
        { competitionId: "c1", eventId: "e1" },
        send,
        [],
        startedIn,
      ),
    ).rejects.toMatchObject({ name: "SessionChangedError" });
    expect(enqueueMutation).not.toHaveBeenCalled();
  });
});

describe("an action is bound to the identity it started under (#902)", () => {
  /** What the registration hook does: generation recorded at the tap. */
  const register = (startedIn: number) =>
    submitRegistrationAction(
      "register",
      { competitionId: "c1", eventId: "e1", partnerName: "A's partner" },
      () =>
        api.post(
          "/competitions/c1/register",
          { eventId: "e1" },
          sessionConfig(startedIn),
        ),
      [],
      startedIn,
    );

  it("a change between the tap and the send: neither sent nor queued", async () => {
    const startedIn = mockGeneration; // the tap (onMutate)
    identityChanges(); // a logout lands while the cache is cancelled

    await expect(register(startedIn)).rejects.toMatchObject({
      name: "SessionChangedError",
    });

    expect(adapter).not.toHaveBeenCalled();
    expect(enqueueMutation).not.toHaveBeenCalled();
  });

  it("a change during the connectivity check: neither sent nor queued", async () => {
    mockNetInfoFetch.mockImplementationOnce(async () => {
      identityChanges();
      return { isConnected: true, isInternetReachable: true };
    });

    await expect(register(mockGeneration)).rejects.toMatchObject({
      name: "SessionChangedError",
    });

    expect(adapter).not.toHaveBeenCalled();
    expect(enqueueMutation).not.toHaveBeenCalled();
  });

  it("offline: a change during the connectivity check is not queued", async () => {
    mockNetInfoFetch.mockImplementationOnce(async () => {
      identityChanges();
      return { isConnected: false };
    });

    await expect(register(mockGeneration)).rejects.toMatchObject({
      name: "SessionChangedError",
    });

    expect(enqueueMutation).not.toHaveBeenCalled();
  });

  it("the request keeps the stamp it was given instead of taking a new one", async () => {
    const startedIn = mockGeneration;
    identityChanges();

    await expectCancelled(
      api.post("/competitions/c1/register", {}, sessionConfig(startedIn)),
    );

    expect(adapter).not.toHaveBeenCalled();
  });

  it("same identity throughout: sent once, as that identity", async () => {
    await expect(register(mockGeneration)).resolves.toMatchObject({
      status: "sent",
    });

    expect(sentTokens()).toEqual(["Bearer token-A"]);
  });
});

describe("nothing goes out while an identity change is under way (#902)", () => {
  it("a request started mid-change is cancelled before any token read", async () => {
    identityChangeStarts();

    await expectCancelled(api.get("/users/me"));

    expect(mockGetAccessToken).not.toHaveBeenCalled();
    expect(adapter).not.toHaveBeenCalled();
  });

  it("a token read that ends mid-change is never sent", async () => {
    mockGetAccessToken.mockImplementationOnce(async () => {
      identityChangeStarts();
      return "token-A";
    });

    await expectCancelled(api.get("/users/me"));

    expect(adapter).not.toHaveBeenCalled();
  });

  it("a stamp recorded mid-change is refused even once the change is over", async () => {
    identityChangeStarts();
    const startedIn = mockGeneration;
    identityChangeStarts(); // the change completes

    await expectCancelled(
      api.post("/competitions/c1/register", {}, sessionConfig(startedIn)),
    );

    expect(adapter).not.toHaveBeenCalled();
  });
});

describe("controls: retries within the same identity still go out", () => {
  it("429: retried once after Retry-After, with the same token", async () => {
    adapter.mockImplementationOnce((config) =>
      failWith(config, 429, { "retry-after": "0" }),
    );

    await expect(
      api.post("/competitions/c1/register", {}, sessionConfig(0)),
    ).resolves.toMatchObject({ status: 200 });

    expect(sentTokens()).toEqual(["Bearer token-A", "Bearer token-A"]);
  });

  it("network error: retried with the same token", async () => {
    adapter.mockImplementationOnce((config) => failWith(config));

    await expect(
      api.post("/competitions/c1/register", {}, sessionConfig(0)),
    ).resolves.toMatchObject({ status: 200 });

    expect(sentTokens()).toEqual(["Bearer token-A", "Bearer token-A"]);
  });

  it("5xx: retried with the same token", async () => {
    adapter.mockImplementationOnce((config) => failWith(config, 500));

    await expect(
      api.post("/competitions/c1/register", {}, sessionConfig(0)),
    ).resolves.toMatchObject({ status: 200 });

    expect(sentTokens()).toEqual(["Bearer token-A", "Bearer token-A"]);
  });
});

/**
 * Tests for the api axios instance.
 * Mocks config and dependencies so we can test interceptor behavior.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AxiosError, InternalAxiosRequestConfig } from "axios";
import api from "../api";
import { TokenStoreUnavailableError } from "../../api/tokenStoreErrors";

const mockWarn = jest.fn();
const mockInfo = jest.fn();
const mockError = jest.fn();

jest.mock("../../config", () => ({
  BACKEND_URL: "http://test.local",
  API_TIMEOUT_MS: 30000,
  API_RETRY_MAX_RETRIES: 2,
  API_RETRY_INITIAL_DELAY_MS: 1000,
}));

jest.mock("../../utils/logger", () => ({
  createLogger: () => ({
    error: (...args: unknown[]): void => {
      mockError(...args);
    },
    warn: (...args: unknown[]): void => {
      mockWarn(...args);
    },
    info: (...args: unknown[]): void => {
      mockInfo(...args);
    },
  }),
}));

// LogService mock removed as it is no longer used

const mockRetryAxios = jest.fn();
jest.mock("../../utils/retry", () => ({
  ...jest.requireActual<typeof import("../../utils/retry")>(
    "../../utils/retry",
  ),
  retryAxios: (fn: () => Promise<unknown>): Promise<unknown> =>
    mockRetryAxios(fn) as Promise<unknown>,
}));

const mockWakeBackend = jest.fn();
const mockAwaitBackendForWrite = jest.fn();
jest.mock("../../utils/backendWake", () => ({
  wakeBackend: (): Promise<boolean> => mockWakeBackend() as Promise<boolean>,
  awaitBackendForWrite: (): Promise<void> =>
    mockAwaitBackendForWrite() as Promise<void>,
  noteBackendAnswer: jest.fn(),
}));

const mockRefreshSession = jest.fn();
jest.mock("../../api/sessionRefresh", () => ({
  refreshSession: (): Promise<string | null> =>
    mockRefreshSession() as Promise<string | null>,
}));

const mockGetAccessToken = jest.fn();
jest.mock("../../api/tokenStore", () => ({
  getAccessToken: (): Promise<string | undefined> =>
    mockGetAccessToken() as Promise<string | undefined>,
  // Same identity throughout (see api.sessionGeneration.test.ts, #893).
  getSessionGeneration: (): number => 0,
}));

describe("api", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
    mockRetryAxios.mockImplementation((fn: () => Promise<unknown>) => fn());
    mockRefreshSession.mockResolvedValue(null);
    mockGetAccessToken.mockResolvedValue(undefined);
    // Par défaut : réveil désactivé (comportement dev) → les chemins de retry
    // existants restent inchangés.
    mockWakeBackend.mockResolvedValue(false);
  });

  it("exports axios instance with expected methods", () => {
    expect(api).toBeDefined();

    expect(api.get).toBeDefined();

    expect(api.post).toBeDefined();

    expect(api.request).toBeDefined();
  });

  it("injects auth token from the token store when present", async () => {
    mockGetAccessToken.mockResolvedValue("test-token-123");

    const mockAdapter = jest.fn().mockResolvedValue({
      data: {},
      status: 200,
      config: { url: "/test", method: "get" },
    });
    const originalAdapter = api.defaults.adapter;
    api.defaults.adapter = mockAdapter;

    await api.get("/test");

    expect(mockAdapter).toHaveBeenCalled();
    const adapterConfig = mockAdapter.mock.calls[0][0];
    expect(adapterConfig.headers?.Authorization).toBe("Bearer test-token-123");

    api.defaults.adapter = originalAdapter;
  });

  it("continues without auth header when AsyncStorage has no token", async () => {
    const mockAdapter = jest.fn().mockResolvedValue({
      data: {},
      status: 200,
      config: { url: "/test", method: "get" },
    });
    const originalAdapter = api.defaults.adapter;
    api.defaults.adapter = mockAdapter;

    await api.get("/test");

    const adapterConfig = mockAdapter.mock.calls[0][0];
    expect(adapterConfig.headers?.Authorization).toBeUndefined();

    api.defaults.adapter = originalAdapter;
  });

  it("uses correct baseURL from config", () => {
    expect(api.defaults.baseURL).toBe("http://test.local");
  });

  it("has timeout configured", () => {
    expect(api.defaults.timeout).toBe(30000);
  });

  it("on 401 refreshes the token and retries the request once", async () => {
    mockRefreshSession.mockResolvedValue("new-token");

    const err401 = Object.assign(new Error("Unauthorized"), {
      response: { status: 401 },
      config: { url: "/tracks", method: "get" },
    }) as unknown as AxiosError;

    const mockAdapter = jest
      .fn()
      .mockRejectedValueOnce(err401)
      .mockResolvedValueOnce({
        data: { ok: true },
        status: 200,
        statusText: "OK",
        headers: {},
        config: { url: "/tracks" },
      });
    const originalAdapter = api.defaults.adapter;
    api.defaults.adapter = mockAdapter;

    const res = await api.get("/tracks");

    expect(res.data).toEqual({ ok: true });
    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
    expect(mockAdapter).toHaveBeenCalledTimes(2);

    api.defaults.adapter = originalAdapter;
  });

  it("on 401 for auth/login does not clear token to avoid cycles", async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(
      JSON.stringify({
        authToken: "bad-token",
        isLoggedIn: true,
      }),
    );

    const err401 = Object.assign(new Error("Invalid credentials"), {
      response: { status: 401 },
      config: { url: "/auth/login", method: "post" },
    }) as unknown as AxiosError;

    const mockAdapter = jest.fn().mockRejectedValue(err401);
    const originalAdapter = api.defaults.adapter;
    api.defaults.adapter = mockAdapter;

    await expect(api.post("/auth/login", {})).rejects.toEqual(err401);

    expect(mockWarn).not.toHaveBeenCalled();
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();

    api.defaults.adapter = originalAdapter;
  });

  // #937: a wrong confirmation password (change-password, DELETE /users/me)
  // is a 403 WRONG_PASSWORD — the session is valid, nothing to refresh.
  it("on 403 WRONG_PASSWORD rejects without refreshing the session", async () => {
    const err403 = Object.assign(new Error("Forbidden"), {
      response: {
        status: 403,
        data: {
          code: "WRONG_PASSWORD",
          message: "Mot de passe actuel incorrect",
        },
      },
      config: { url: "/auth/change-password", method: "post" },
    }) as unknown as AxiosError;

    const mockAdapter = jest.fn().mockRejectedValue(err403);
    const originalAdapter = api.defaults.adapter;
    api.defaults.adapter = mockAdapter;

    await expect(api.post("/auth/change-password", {})).rejects.toEqual(err403);

    expect(mockRefreshSession).not.toHaveBeenCalled();
    expect(mockAdapter).toHaveBeenCalledTimes(1);

    api.defaults.adapter = originalAdapter;
  });

  it("on 4xx error rejects without retry", async () => {
    const err404 = Object.assign(new Error("Not Found"), {
      response: { status: 404 },
      config: { url: "/tracks/missing", method: "get", _retry: false },
    }) as unknown as AxiosError;

    const mockAdapter = jest.fn().mockRejectedValue(err404);
    const originalAdapter = api.defaults.adapter;
    api.defaults.adapter = mockAdapter;

    await expect(api.get("/tracks/missing")).rejects.toEqual(err404);

    expect(mockRetryAxios).not.toHaveBeenCalled();

    api.defaults.adapter = originalAdapter;
  });

  it("on network error triggers retry", async () => {
    const networkErr = Object.assign(new Error("Network Error"), {
      response: undefined,
      config: {
        url: "/health",
        method: "get",
        _retry: false,
      },
    }) as unknown as AxiosError;

    let callCount = 0;
    const mockAdapter = jest.fn().mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return Promise.reject(networkErr);
      }
      return Promise.resolve({
        data: { status: "ok" },
        status: 200,
        config: { url: "/health", method: "get" },
      });
    });
    const originalAdapter = api.defaults.adapter;
    api.defaults.adapter = mockAdapter;

    mockRetryAxios.mockImplementation(async (fn: () => Promise<unknown>) => {
      return fn();
    });

    const res = await api.get("/health");

    expect(mockRetryAxios).toHaveBeenCalled();
    expect(res.data).toEqual({ status: "ok" });

    api.defaults.adapter = originalAdapter;
  });

  it("on 5xx error triggers retry and succeeds", async () => {
    const err503 = Object.assign(new Error("Service Unavailable"), {
      response: { status: 503 },
      config: { url: "/tracks", method: "get", _retry: false },
    }) as unknown as AxiosError;

    let callCount = 0;
    const mockAdapter = jest.fn().mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return Promise.reject(err503);
      }
      return Promise.resolve({
        data: [{ id: "1" }],
        status: 200,
        config: { url: "/tracks", method: "get" },
      });
    });

    const originalAdapter = api.defaults.adapter;
    api.defaults.adapter = mockAdapter;

    mockRetryAxios.mockImplementation((fn: () => Promise<unknown>) => fn());

    const res = await api.get("/tracks");

    expect(mockRetryAxios).toHaveBeenCalled();
    expect(res.data).toEqual([{ id: "1" }]);

    api.defaults.adapter = originalAdapter;
  });

  it("on 5xx error retry fails and rejects", async () => {
    const err503 = Object.assign(new Error("Service Unavailable"), {
      response: { status: 503 },
      config: { url: "/tracks", method: "get", _retry: false },
    }) as unknown as AxiosError;

    const mockAdapter = jest.fn().mockRejectedValue(err503);
    const originalAdapter = api.defaults.adapter;
    api.defaults.adapter = mockAdapter;

    mockRetryAxios.mockRejectedValue(err503);

    await expect(api.get("/tracks")).rejects.toEqual(err503);

    expect(mockRetryAxios).toHaveBeenCalled();

    api.defaults.adapter = originalAdapter;
  });

  it("on 401 rejects when the silent refresh fails", async () => {
    mockRefreshSession.mockResolvedValue(null);

    const err401 = Object.assign(new Error("Unauthorized"), {
      response: { status: 401 },
      config: { url: "/users/me", method: "get" },
    }) as unknown as AxiosError;

    const mockAdapter = jest.fn().mockRejectedValue(err401);
    const originalAdapter = api.defaults.adapter;
    api.defaults.adapter = mockAdapter;

    await expect(api.get("/users/me")).rejects.toEqual(err401);

    expect(mockRefreshSession).toHaveBeenCalledTimes(1);

    api.defaults.adapter = originalAdapter;
  });

  it("on 401 for auth/forgot-password does not clear token", async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(
      JSON.stringify({ authToken: "token", isLoggedIn: true }),
    );

    const err401 = Object.assign(new Error("Invalid"), {
      response: { status: 401 },
      config: { url: "/auth/forgot-password", method: "post" },
    }) as unknown as AxiosError;

    const mockAdapter = jest.fn().mockRejectedValue(err401);
    const originalAdapter = api.defaults.adapter;
    api.defaults.adapter = mockAdapter;

    await expect(api.post("/auth/forgot-password", {})).rejects.toEqual(err401);

    expect(mockWarn).not.toHaveBeenCalled();
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();

    api.defaults.adapter = originalAdapter;
  });

  it("on network error wakes the backend and replays once (no fast retry)", async () => {
    mockWakeBackend.mockResolvedValue(true);

    const networkErr = Object.assign(new Error("Network request failed"), {
      response: undefined,
      config: { url: "/licenses/me", method: "get" },
    }) as unknown as AxiosError;

    let callCount = 0;
    const mockAdapter = jest.fn().mockImplementation(() => {
      callCount++;
      if (callCount === 1) return Promise.reject(networkErr);
      return Promise.resolve({
        data: { ok: true },
        status: 200,
        config: { url: "/licenses/me", method: "get" },
      });
    });
    const originalAdapter = api.defaults.adapter;
    api.defaults.adapter = mockAdapter;

    const res = await api.get("/licenses/me");

    expect(res.data).toEqual({ ok: true });
    expect(mockWakeBackend).toHaveBeenCalledTimes(1);
    expect(mockAdapter).toHaveBeenCalledTimes(2); // original + replay
    expect(mockRetryAxios).not.toHaveBeenCalled();

    api.defaults.adapter = originalAdapter;
  });

  it("on 503 wakes the backend and replays once", async () => {
    mockWakeBackend.mockResolvedValue(true);

    const err503 = Object.assign(new Error("Service Unavailable"), {
      response: { status: 503 },
      config: { url: "/competitions", method: "get" },
    }) as unknown as AxiosError;

    let callCount = 0;
    const mockAdapter = jest.fn().mockImplementation(() => {
      callCount++;
      if (callCount === 1) return Promise.reject(err503);
      return Promise.resolve({
        data: [{ id: "1" }],
        status: 200,
        config: { url: "/competitions", method: "get" },
      });
    });
    const originalAdapter = api.defaults.adapter;
    api.defaults.adapter = mockAdapter;

    const res = await api.get("/competitions");

    expect(res.data).toEqual([{ id: "1" }]);
    expect(mockWakeBackend).toHaveBeenCalledTimes(1);
    expect(mockRetryAxios).not.toHaveBeenCalled();

    api.defaults.adapter = originalAdapter;
  });

  it("falls back to the classic retry when the wake declines (disabled)", async () => {
    mockWakeBackend.mockResolvedValue(false);

    const networkErr = Object.assign(new Error("Network Error"), {
      response: undefined,
      config: { url: "/health", method: "get" },
    }) as unknown as AxiosError;

    let callCount = 0;
    const mockAdapter = jest.fn().mockImplementation(() => {
      callCount++;
      if (callCount === 1) return Promise.reject(networkErr);
      return Promise.resolve({
        data: { status: "ok" },
        status: 200,
        config: { url: "/health", method: "get" },
      });
    });
    const originalAdapter = api.defaults.adapter;
    api.defaults.adapter = mockAdapter;

    const res = await api.get("/health");

    expect(mockWakeBackend).toHaveBeenCalledTimes(1);
    expect(mockRetryAxios).toHaveBeenCalled(); // le retry classique a pris le relais
    expect(res.data).toEqual({ status: "ok" });

    api.defaults.adapter = originalAdapter;
  });

  it("aborts quietly when the token store is unreadable (locked iPhone, #582)", async () => {
    mockGetAccessToken.mockRejectedValue(
      new TokenStoreUnavailableError(
        new Error("User interaction is not allowed."),
      ),
    );
    const mockAdapter = jest.fn();
    const originalAdapter = api.defaults.adapter;
    api.defaults.adapter = mockAdapter;

    await expect(api.get("/test")).rejects.toBeInstanceOf(
      TokenStoreUnavailableError,
    );

    // Never sent anonymously (→ 401 → refresh/logout), no wake, no Sentry.
    expect(mockAdapter).not.toHaveBeenCalled();
    expect(mockWakeBackend).not.toHaveBeenCalled();
    expect(mockRefreshSession).not.toHaveBeenCalled();
    expect(mockError).not.toHaveBeenCalled();

    api.defaults.adapter = originalAdapter;
  });

  describe("writes on a slow or sleeping backend (#1259)", () => {
    const timeoutError = () =>
      new AxiosError("timeout of 30000ms exceeded", AxiosError.ECONNABORTED);

    it("never sends a timed-out write again, and says it may have worked", async () => {
      mockWakeBackend.mockResolvedValue(true);
      const adapter = jest.fn((config: InternalAxiosRequestConfig) => {
        const error = timeoutError();
        error.config = config;
        return Promise.reject(error);
      });

      await expect(
        api.post("/auth/register", { email: "a@b.fr" }, { adapter }),
      ).rejects.toThrow(/Vérifiez si votre demande a été prise en compte/);

      expect(adapter).toHaveBeenCalledTimes(1);
      expect(mockWakeBackend).not.toHaveBeenCalled();
    });

    it("waits for the backend before sending a write", async () => {
      const order: string[] = [];
      mockAwaitBackendForWrite.mockImplementation(() => {
        order.push("awake");
        return Promise.resolve();
      });
      const adapter = jest.fn((config: InternalAxiosRequestConfig) => {
        order.push(`sent ${config.method}`);
        return Promise.resolve({
          data: {},
          status: 201,
          statusText: "Created",
          headers: {},
          config,
        });
      });

      await api.post("/auth/register", {}, { adapter });
      await api.get("/tracks", { adapter });

      expect(order).toEqual(["awake", "sent post", "sent get"]);
    });

    it("still replays a read that timed out", async () => {
      mockWakeBackend.mockResolvedValue(true);
      const adapter = jest
        .fn()
        .mockImplementationOnce((config: InternalAxiosRequestConfig) => {
          const error = timeoutError();
          error.config = config;
          return Promise.reject(error);
        })
        .mockImplementation((config: InternalAxiosRequestConfig) =>
          Promise.resolve({
            data: "ok",
            status: 200,
            statusText: "OK",
            headers: {},
            config,
          }),
        );

      await expect(api.get("/tracks", { adapter })).resolves.toMatchObject({
        data: "ok",
      });
      expect(adapter).toHaveBeenCalledTimes(2);
    });
  });

  describe("429 rate limiting (#585)", () => {
    const make429 = (headers: Record<string, string> = {}): AxiosError =>
      Object.assign(new Error("Too Many Requests"), {
        isAxiosError: true,
        response: { status: 429, headers },
        config: { url: "/tracks", method: "get" },
      }) as unknown as AxiosError;

    const ok = {
      data: { ok: true },
      status: 200,
      statusText: "OK",
      headers: {},
      config: { url: "/tracks" },
    };

    afterEach(() => {
      jest.useRealTimers();
    });

    it("without Retry-After: no retry, rejects at once", async () => {
      const mockAdapter = jest.fn().mockRejectedValue(make429());
      const originalAdapter = api.defaults.adapter;
      api.defaults.adapter = mockAdapter;

      await expect(api.get("/tracks")).rejects.toMatchObject({
        response: { status: 429 },
      });
      expect(mockAdapter).toHaveBeenCalledTimes(1);
      expect(mockRetryAxios).not.toHaveBeenCalled();
      expect(mockWakeBackend).not.toHaveBeenCalled();

      api.defaults.adapter = originalAdapter;
    });

    it("with Retry-After: waits for it, then retries exactly once", async () => {
      jest.useFakeTimers();
      const mockAdapter = jest
        .fn()
        .mockRejectedValueOnce(make429({ "retry-after": "2" }))
        .mockResolvedValueOnce(ok);
      const originalAdapter = api.defaults.adapter;
      api.defaults.adapter = mockAdapter;

      const pending = api.get("/tracks");
      // Let the interceptor reach its wait.
      await jest.advanceTimersByTimeAsync(1999);
      expect(mockAdapter).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(1);

      const res = await pending;
      expect(res.data).toEqual({ ok: true });
      expect(mockAdapter).toHaveBeenCalledTimes(2);
      expect(mockRetryAxios).not.toHaveBeenCalled();

      api.defaults.adapter = originalAdapter;
    });

    it("a second 429 after the retry is not retried again", async () => {
      jest.useFakeTimers();
      const mockAdapter = jest
        .fn()
        .mockRejectedValue(make429({ "retry-after": "0" }));
      const originalAdapter = api.defaults.adapter;
      api.defaults.adapter = mockAdapter;

      const pending = api.get("/tracks");
      const assertion = expect(pending).rejects.toMatchObject({
        response: { status: 429 },
      });
      await jest.runAllTimersAsync();
      await assertion;
      expect(mockAdapter).toHaveBeenCalledTimes(2); // original + one retry

      api.defaults.adapter = originalAdapter;
    });

    it("a Retry-After beyond the cap is not honoured: no retry", async () => {
      const mockAdapter = jest
        .fn()
        .mockRejectedValue(make429({ "retry-after": "60" }));
      const originalAdapter = api.defaults.adapter;
      api.defaults.adapter = mockAdapter;

      await expect(api.get("/tracks")).rejects.toMatchObject({
        response: { status: 429 },
      });
      expect(mockAdapter).toHaveBeenCalledTimes(1);

      api.defaults.adapter = originalAdapter;
    });
  });

  it("proceeds without auth header and logs when token retrieval throws", async () => {
    mockGetAccessToken.mockRejectedValue(new Error("secure store error"));

    const mockAdapter = jest.fn().mockResolvedValue({
      data: {},
      status: 200,
      config: { url: "/test", method: "get" },
    });
    const originalAdapter = api.defaults.adapter;
    api.defaults.adapter = mockAdapter;

    await api.get("/test");

    expect(mockAdapter).toHaveBeenCalled();
    const adapterConfig = mockAdapter.mock.calls[0][0];
    expect(adapterConfig.headers?.Authorization).toBeUndefined();
    expect(mockError).toHaveBeenCalledWith(
      "Error retrieving auth token",
      expect.any(Error),
    );

    api.defaults.adapter = originalAdapter;
  });
});

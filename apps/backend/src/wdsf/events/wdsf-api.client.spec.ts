import type { HttpService } from "@nestjs/axios";
import type { ConfigService } from "@nestjs/config";
import { AxiosError, AxiosHeaders, type AxiosResponse } from "axios";
import { of, throwError } from "rxjs";
import type { CircuitBreakerService } from "../../common/circuit-breaker/circuit-breaker.service";
import { WdsfApiClient } from "./wdsf-api.client";

function httpError(status: number, retryAfter?: string) {
  const headers = retryAfter ? { "retry-after": retryAfter } : {};
  return new AxiosError("refused", undefined, undefined, undefined, {
    status,
    headers,
    config: { headers: new AxiosHeaders() },
  } as AxiosResponse);
}

describe("WdsfApiClient", () => {
  const env: Record<string, string | undefined> = {};
  const http = { get: jest.fn() };
  const breaker = {
    fire: jest.fn((_key: string, fn: () => Promise<unknown>) => fn()),
  };
  let client: WdsfApiClient;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    env.WDSF_API_KEY = " token ";
    env.WDSF_API_V2_URL = undefined;
    http.get.mockReturnValue(of({ data: [] }));
    client = new WdsfApiClient(
      { get: (key: string) => env[key] } as unknown as ConfigService,
      http as unknown as HttpService,
      breaker as unknown as CircuitBreakerService,
    );
  });
  afterEach(() => jest.useRealTimers());

  it("reads the API v2 through the circuit breaker", async () => {
    await client.get("list", "/participant", ["a", "b"], { competitionId: 1 });
    expect(breaker.fire).toHaveBeenCalledWith(
      "wdsf-events",
      expect.any(Function),
    );
    expect(http.get).toHaveBeenCalledWith(
      "https://api.wdsf.org/api/2/participant",
      expect.objectContaining({
        params: { competitionId: 1 },
        headers: {
          "X-WDSF-API-KEY": "token",
          Accept:
            "application/vnd.worlddancesport.a+json, application/vnd.worlddancesport.b+json",
        },
      }),
    );
  });

  it("uses the configured address", async () => {
    env.WDSF_API_V2_URL = "https://sandbox.test";
    await client.get("list", "/group", ["groups"]);
    expect(http.get.mock.calls[0][0]).toBe("https://sandbox.test/group");
  });

  it("fails without a v2 token, sending nothing", async () => {
    env.WDSF_API_KEY = "";
    await expect(client.get("list", "/group", ["groups"])).rejects.toThrow(
      "not configured",
    );
    expect(http.get).not.toHaveBeenCalled();
  });

  it("spaces the requests of a kind", async () => {
    const all = Promise.all([1, 2, 3].map(() => client.get("list", "/x", [])));
    await jest.advanceTimersByTimeAsync(399);
    expect(http.get).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(401);
    await all;
    expect(http.get).toHaveBeenCalledTimes(3);
  });

  it("honours a short Retry-After once", async () => {
    http.get.mockReturnValueOnce(throwError(() => httpError(429, "2")));
    const read = client.get("detail", "/x", []);
    await jest.advanceTimersByTimeAsync(1_999);
    expect(http.get).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(await read).toEqual([]);
  });

  it.each([httpError(429, "60"), httpError(500), new Error("network")])(
    "does not retry other failures",
    async (error) => {
      http.get.mockReturnValue(throwError(() => error));
      await expect(client.get("detail", "/x", [])).rejects.toBe(error);
      expect(http.get).toHaveBeenCalledTimes(1);
    },
  );
});

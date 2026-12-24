import { SessionChangedError } from "../../api/tokenStoreErrors";
import { wakeBackend } from "../backendWake";
import { HttpError, httpGet, httpPost } from "../httpInterceptor";
import { isSameSession } from "../sessionGeneration";

jest.mock("../backendWake", () => ({
  wakeBackend: jest.fn(),
  awaitBackendForWrite: jest.fn(() => Promise.resolve()),
}));
jest.mock("../sessionGeneration", () => ({
  currentSessionGeneration: () => 2,
  isSameSession: jest.fn(),
}));

const mockWake = jest.mocked(wakeBackend);
const mockSameSession = jest.mocked(isSameSession);
const originalFetch = global.fetch;

function abortError(): Error {
  const error = new Error("The operation was aborted.");
  error.name = "AbortError";
  return error;
}

const answer = {
  ok: true,
  headers: new Headers({ "content-type": "application/json" }),
  json: () => Promise.resolve({ results: [] }),
};

describe("httpRequest — timeout on a sleeping backend", () => {
  let fetchMock: jest.Mock;

  beforeEach(() => {
    mockWake.mockReset().mockResolvedValue(true);
    mockSameSession.mockReset().mockReturnValue(true);
    fetchMock = jest.fn().mockRejectedValueOnce(abortError());
    global.fetch = fetchMock;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("wakes the backend silently, then replays the read once", async () => {
    fetchMock.mockResolvedValueOnce(answer);

    await expect(httpGet("/career/me")).resolves.toEqual({ results: [] });

    expect(mockWake).toHaveBeenCalledWith({ silent: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("gives up after one replay", async () => {
    fetchMock.mockRejectedValue(abortError());

    await expect(httpGet("/career/me")).rejects.toMatchObject({
      statusCode: 408,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not replay when the backend did not wake", async () => {
    mockWake.mockResolvedValue(false);

    await expect(httpGet("/career/me")).rejects.toBeInstanceOf(HttpError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("never replays a write: it may have reached the server", async () => {
    await expect(httpPost("/licenses", {})).rejects.toMatchObject({
      statusCode: 408,
    });
    expect(mockWake).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("drops the replay when the account changed during the wake", async () => {
    mockSameSession.mockReturnValue(false);

    await expect(httpGet("/career/me")).rejects.toBeInstanceOf(
      SessionChangedError,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

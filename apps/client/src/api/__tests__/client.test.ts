/**
 * Generated OpenAPI client wiring (api/client.ts): neither its first send
 * (#902) nor its 401 replay (#893) crosses an identity change.
 */
type RequestFn = (request: Request) => Promise<Request>;
type ResponseFn = (response: Response, request: Request) => Promise<Response>;

const mockRequestFns: RequestFn[] = [];
const mockResponseFns: ResponseFn[] = [];
jest.mock("../generated/client.gen", () => ({
  client: {
    setConfig: jest.fn(),
    interceptors: {
      request: { use: (fn: RequestFn) => mockRequestFns.push(fn) },
      response: { use: (fn: ResponseFn) => mockResponseFns.push(fn) },
    },
  },
}));
jest.mock("../../config", () => ({ BACKEND_URL: "https://api.example" }));
jest.mock("../../services/analytics/usage", () => ({
  usage: { onApiSuccess: jest.fn() },
}));

const mockRefreshSession = jest.fn<Promise<string | null>, []>();
jest.mock("../sessionRefresh", () => ({
  refreshSession: () => mockRefreshSession(),
}));

let mockGeneration = 0;
const mockGetAccessToken = jest.fn<Promise<string>, []>();
jest.mock("../tokenStore", () => ({
  getAccessToken: () => mockGetAccessToken(),
  getSessionGeneration: () => mockGeneration,
}));

beforeAll(() => {
  // Loaded once the interceptor arrays above exist (imports are hoisted).
  jest.requireActual<object>("../client");
});

const fetchMock = jest.fn<Promise<Response>, [Request]>();
const unauthorized = { status: 401, ok: false } as Response;

/** Runs a GET through the request interceptor, then the 401 handler. */
async function getThat401(): Promise<Response> {
  const sent = await mockRequestFns[0](
    new Request("https://api.example/users/me"),
  );
  return mockResponseFns[0](unauthorized, sent);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockGeneration = 0;
  mockGetAccessToken.mockImplementation(async () =>
    mockGeneration === 0 ? "token-A" : "token-B",
  );
  global.fetch = fetchMock as unknown as typeof fetch;
  fetchMock.mockResolvedValue({ status: 200, ok: true } as Response);
});

describe("generated client 401 replay (#893)", () => {
  it("replays a GET once refreshed, same identity", async () => {
    mockRefreshSession.mockResolvedValue("token-A2");

    const response = await getThat401();

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0].headers.get("Authorization")).toBe(
      "Bearer token-A2",
    );
  });

  it("does not replay when the identity changed during the refresh", async () => {
    mockRefreshSession.mockImplementation(async () => {
      mockGeneration += 2;
      return "token-B";
    });

    const response = await getThat401();

    expect(response).toBe(unauthorized);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("generated client first send (#902)", () => {
  const send = () =>
    mockRequestFns[0](
      new Request("https://api.example/users/me", { method: "DELETE" }),
    );

  it("is aborted when its token read straddles an identity change", async () => {
    mockGetAccessToken.mockImplementationOnce(async () => {
      mockGeneration += 2; // logout, or either end of a support access
      return "token-B";
    });

    await expect(send()).rejects.toMatchObject({
      name: "SessionChangedError",
    });
  });

  it("is aborted when its token read ends while a change is under way", async () => {
    mockGetAccessToken.mockImplementationOnce(async () => {
      mockGeneration += 1;
      return "token-A";
    });

    await expect(send()).rejects.toMatchObject({
      name: "SessionChangedError",
    });
  });

  it("is aborted, without reading a token, when started mid-change", async () => {
    mockGeneration = 1;

    await expect(send()).rejects.toMatchObject({
      name: "SessionChangedError",
    });
    expect(mockGetAccessToken).not.toHaveBeenCalled();
  });

  it("goes out with the token of a settled identity (control)", async () => {
    mockGeneration = 2;

    const sent = await send();

    expect(sent.headers.get("Authorization")).toBe("Bearer token-B");
  });
});

describe("generated client wrong password (#937)", () => {
  it("does not refresh on a 403 WRONG_PASSWORD from DELETE /users/me", async () => {
    const sent = await mockRequestFns[0](
      new Request("https://api.example/users/me", { method: "DELETE" }),
    );
    const forbidden = { status: 403, ok: false } as Response;

    const response = await mockResponseFns[0](forbidden, sent);

    expect(response).toBe(forbidden);
    expect(mockRefreshSession).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

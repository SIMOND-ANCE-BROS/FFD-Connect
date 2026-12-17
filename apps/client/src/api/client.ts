/**
 * Configures the auto-generated OpenAPI client with the app's base URL and auth.
 *
 * Import this module once at app startup (e.g. in App.tsx or queryClient)
 * before using any generated SDK function.
 */
import { BACKEND_URL } from "../config";
import { client } from "./generated/client.gen";
import { refreshSession } from "./sessionRefresh";
import { getAccessToken, getSessionGeneration } from "./tokenStore";
import { SessionChangedError } from "./tokenStoreErrors";
import { isSameSession } from "../utils/sessionGeneration";
import { usage } from "../services/analytics/usage";

/** Identity generation each request was sent under (see services/api.ts). */
const sentUnder = new WeakMap<Request, number>();

// BACKEND_URL already includes the /api/v1 prefix (both dev and prod), so the
// generated client uses it as-is. Appending /api/v1 again would double it.
client.setConfig({
  baseUrl: BACKEND_URL,
});

// Inject auth token on every request — from SecureStore via tokenStore, the
// same source as the manual Axios client in services/api.ts. If the token
// store is unreadable (locked iPhone, #582) getAccessToken throws a
// TokenStoreUnavailableError: the request is aborted (returned as `error`)
// rather than sent anonymously — never treated as "logged out".
// Same for a request started while an identity change is under way, or whose
// token read straddles one (#902): the token read may be the previous
// account's, none or the next one's — it is aborted with a
// SessionChangedError, never sent.
client.interceptors.request.use(async (request) => {
  const startedIn = getSessionGeneration();
  if (!isSameSession(startedIn)) throw new SessionChangedError();
  const token = await getAccessToken();
  if (!isSameSession(startedIn)) throw new SessionChangedError();
  if (token) {
    request.headers.set("Authorization", `Bearer ${token}`);
  }
  sentUnder.set(request, startedIn);
  return request;
});

// On 401 (expired access token): refresh silently and replay the request once.
// Only safe/idempotent, bodyless requests (GET/HEAD) are auto-retried — those
// are exactly the reads that break when the token expires mid-session. For
// non-idempotent requests we still refresh (so the next call succeeds) but do
// not replay a possibly-consumed body.
client.interceptors.response.use(async (response, request) => {
  if (response.status !== 401 || request.url.includes("/auth/")) {
    return response;
  }

  const newToken = await refreshSession();
  if (!newToken) return response;

  const method = (request.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    return response;
  }
  // Identity changed since the request was sent (login, logout, support
  // access, #893): its replay would read the next account's data for a
  // screen of the previous one. The 401 is returned as is.
  if (!isSameSession(sentUnder.get(request))) return response;

  const retried = new Request(request, {});
  retried.headers.set("Authorization", `Bearer ${newToken}`);
  return fetch(retried);
});

// Lot 5: a successful response proves the backend is awake — the only moment
// anonymous usage batches may be sent (never wakes the scale-to-zero app).
client.interceptors.response.use((response) => {
  if (response.ok) usage.onApiSuccess();
  return response;
});

export { client };

import axios, {
  AxiosError,
  AxiosInstance,
  AxiosRequestConfig,
  CanceledError,
} from "axios";
import {
  API_RETRY_INITIAL_DELAY_MS,
  API_RETRY_MAX_RETRIES,
  API_TIMEOUT_MS,
  BACKEND_URL,
} from "../config";
import { ERROR_MESSAGES } from "../constants/errorMessages";
import { createLogger } from "../utils/logger";
import {
  parseRetryAfter,
  retryAxios,
  RETRY_AFTER_MAX_MS,
} from "../utils/retry";
import {
  awaitBackendForWrite,
  noteBackendAnswer,
  wakeBackend,
} from "../utils/backendWake";
import { usage } from "./analytics/usage";
import { refreshSession } from "../api/sessionRefresh";
import { getAccessToken, getSessionGeneration } from "../api/tokenStore";
import { isTokenStoreUnavailable } from "../api/tokenStoreErrors";
import { isSameSession } from "../utils/sessionGeneration";

const logger = createLogger("api");

const api: AxiosInstance = axios.create({
  baseURL: BACKEND_URL,
  timeout: API_TIMEOUT_MS,
});

/**
 * Cancels a request that would go out under another identity than the one it
 * was started for (#893): a wake replay, 401 replay, 429 retry or network/5xx
 * retry landing after a login, a logout, an expired session or either end of
 * a support access. Without it the replay would re-read the token and send
 * account A's write (registration, partner name…) as account B. A stamp taken
 * while an identity change was under way is refused too (#902). A cancel
 * (ERR_CANCELED) is never retried, woken for, nor queued offline
 * (registrationQueue `isNetworkError`).
 */
function assertSameSession(config: AxiosRequestConfig): void {
  if (!isSameSession(config._sessionGeneration)) {
    throw new CanceledError("Identity changed since the request was sent");
  }
}

function isWrite(config: AxiosRequestConfig | undefined): boolean {
  return !["get", "head"].includes((config?.method ?? "get").toLowerCase());
}

function isTimeout(error: AxiosError): boolean {
  return (
    !error.response &&
    (error.code === AxiosError.ECONNABORTED ||
      error.code === AxiosError.ETIMEDOUT)
  );
}

// Request Interceptor — never log auth_config, authToken, or Authorization header values.
api.interceptors.request.use(
  async (config) => {
    // Don't log report requests to avoid noise/cycles
    if (!config.url?.includes("/reports")) {
      try {
        logger.info(
          `API Request: ${config.method?.toUpperCase()} ${config.url}`,
        );
      } catch {
        // Fallback if logger is not available
      }
    }

    // First dispatch: stamp it with the current identity generation. A retry
    // or replay keeps its stamp and is cancelled once the identity moved on.
    config._sessionGeneration ??= getSessionGeneration();
    assertSameSession(config);

    // Sent once, to a backend that is up (#1259). A caller with its own signal
    // bounds the wait itself.
    if (isWrite(config) && !config.signal) {
      await awaitBackendForWrite({ silent: config._silentWake });
      // The wait may span a login or a logout.
      assertSameSession(config);
    }

    // Inject Auth Token (from SecureStore via tokenStore)
    try {
      const token = await getAccessToken();
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
    } catch (error) {
      // Token store unreadable (locked iPhone, #582): the session is intact,
      // so abort the request instead of sending it anonymously (which would
      // 401 and push towards a refresh/logout). Quiet: no Sentry event.
      if (isTokenStoreUnavailable(error)) throw error;
      logger.error("Error retrieving auth token", error);
    }
    // The token read is async: an identity change landing meanwhile may have
    // handed over the next account's token (or none). Never send it as such.
    assertSameSession(config);

    return config;
  },
  (error) => {
    logger.error(
      "API Request Error",
      error instanceof Error ? error : new Error(String(error)),
    );
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
    return Promise.reject(error);
  },
);

// Response Interceptor avec retry automatique pour les erreurs réseau
api.interceptors.response.use(
  (response) => {
    noteBackendAnswer();
    if (!response.config.url?.includes("/reports"))
      try {
        logger.info(`API Response: ${response.status} ${response.config.url}`);
      } catch {
        // Ignore logger errors
      }
    // Lot 5: a successful response proves the backend is awake — the only
    // moment anonymous usage batches may be sent.
    usage.onApiSuccess();
    return response;
  },
  async (error: AxiosError) => {
    // Every log below is a warn (#589): a Sentry breadcrumb, not an event.
    // The caller that awaited the request owns the failure and reports it
    // with `logger.error` and its own context; an error here would double
    // every event (and fire on each retry of a sleeping backend).
    // Aborted by the request interceptor (#582): nothing was sent — no wake,
    // no refresh, no retry, no log.
    if (isTokenStoreUnavailable(error)) return Promise.reject(error);
    // Cancelled — by the caller, or by the request interceptor after an
    // identity change (#893): nothing to wake, refresh, retry or log.
    if (axios.isCancel(error)) return Promise.reject(error);
    const status = error.response ? error.response.status : "Network Error";
    const url = error.config ? error.config.url : "Unknown URL";
    const config = error.config as AxiosRequestConfig & {
      _retry?: boolean;
      _wakeRetry?: boolean;
      _rateLimitRetry?: boolean;
    };

    // A write without answer may have been processed: sending it again would
    // do it twice (#1259: "Un compte existe déjà" on a fresh sign-up).
    if (isWrite(config) && isTimeout(error)) {
      logger.warn(`API Error: write timed out on ${url}`, error, { url });
      error.message = ERROR_MESSAGES.WRITE_TIMEOUT_ERROR;
      return Promise.reject(error);
    }

    // Backend endormi (scale-to-zero) : erreur réseau ou 502/503/504. Axios
    // passe par XHR sur React Native — le wrapper fetch de backendWake ne le
    // couvre pas, et le retry ci-dessous (~3 s) abandonnerait bien avant la
    // fin d'un réveil (~60-120 s). On réveille (overlay + polling /health)
    // puis on rejoue UNE fois. No-op immédiat quand le réveil est désactivé.
    const wakeStatus = error.response?.status;
    const backendMaybeAsleep =
      !error.response ||
      wakeStatus === 502 ||
      wakeStatus === 503 ||
      wakeStatus === 504;
    if (backendMaybeAsleep && !config._wakeRetry) {
      config._wakeRetry = true;
      const ready = await wakeBackend({ silent: config._silentWake });
      if (ready) {
        logger.info(`Backend réveillé — replay de ${url}`);
        return api.request(config);
      }
    }

    // Gérer les erreurs 401 (Unauthorized) — access token expiré.
    // Refresh silencieux + un seul retry. La session n'est terminée (par
    // sessionRefresh) que si le refresh token est lui-même invalide/expiré.
    if (error.response?.status === 401) {
      const isAuthEndpoint =
        !!url &&
        [
          "/auth/login",
          "/auth/register",
          "/auth/refresh",
          "/auth/forgot-password",
        ].some((p) => url.includes(p));

      if (!isAuthEndpoint && !config._retry) {
        config._retry = true;
        const newToken = await refreshSession();
        if (newToken) {
          config.headers = {
            ...(config.headers ?? {}),
            Authorization: `Bearer ${newToken}`,
          };
          return api.request(config);
        }
        logger.info("Refresh échoué — session terminée");
      }

      // Refresh impossible (ou endpoint d'auth) → rejeter sans retry.
      return Promise.reject(error);
    }

    // 429 (rate limited, #585): at most ONE retry, and only after waiting
    // the `Retry-After` the backend sent (seconds or HTTP-date), capped at
    // RETRY_AFTER_MAX_MS. No header, or a longer wait → fail at once: a blind
    // backoff would only feed the throttle. Not a sleeping backend either, so
    // the wake path above never sees it.
    if (error.response?.status === 429) {
      const headers = error.response.headers as
        | Record<string, unknown>
        | undefined;
      const delayMs = parseRetryAfter(headers?.["retry-after"]);
      if (
        !config._rateLimitRetry &&
        delayMs !== null &&
        delayMs <= RETRY_AFTER_MAX_MS
      ) {
        config._rateLimitRetry = true;
        logger.info(`API 429 on ${url} — retrying once in ${delayMs} ms`);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        return api.request(config);
      }
      // Expected outcome, not a bug: a breadcrumb only.
      logger.warn(
        `API Error: 429 on ${url}`,
        error instanceof Error ? error : undefined,
        { status, url },
      );
      return Promise.reject(error);
    }

    // Ne pas retry si déjà tenté ou si c'est une erreur 4xx (sauf 408)
    if (
      config._retry ||
      (error.response?.status &&
        error.response.status >= 400 &&
        error.response.status < 500 &&
        error.response.status !== 408)
    ) {
      logger.warn(
        `API Error: ${status} on ${url}`,
        error instanceof Error ? error : undefined,
        { status, url },
      );
      return Promise.reject(error);
    }

    // Retry automatique pour les erreurs réseau et 5xx
    if (
      !error.response ||
      (error.response.status >= 500 && error.response.status < 600) ||
      error.response.status === 408
    ) {
      // Gérer les erreurs réseau (pas de response)
      if (!error.response) {
        logger.warn(
          `API Error (retry): Network Error on ${url}`,
          error instanceof Error ? error : undefined,
          { url },
        );
        config._retry = true;

        try {
          return await retryAxios(() => api.request(config), {
            maxRetries: API_RETRY_MAX_RETRIES,
            initialDelay: API_RETRY_INITIAL_DELAY_MS,
          });
        } catch (retryError) {
          logger.warn(
            `API Error (after retry): Network Error on ${url}`,
            retryError instanceof Error ? retryError : undefined,
            { url },
          );
          // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
          return Promise.reject(retryError);
        }
      }
      // Erreurs serveur 5xx, 408
      logger.warn(
        "API Error (retry)",
        error instanceof Error ? error : undefined,
        {
          url: error.config?.url,
          status: error.response.status,
        },
      );
      config._retry = true;

      try {
        return await retryAxios(() => api.request(config), {
          maxRetries: API_RETRY_MAX_RETRIES,
          initialDelay: API_RETRY_INITIAL_DELAY_MS,
        });
      } catch (retryError) {
        logger.warn(
          `API Error (after retry): ${status} on ${url}`,
          retryError instanceof Error ? retryError : undefined,
          { url },
        );
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
        return Promise.reject(retryError);
      }
    }

    logger.warn(
      `API Error: ${status} on ${url}`,
      error instanceof Error ? error : undefined,
      { status, url },
    );
    return Promise.reject(error);
  },
);

export default api;

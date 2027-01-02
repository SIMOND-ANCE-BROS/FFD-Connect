import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import axios from "axios";
import { createHash } from "crypto";
import { API_GLOBAL_PREFIX } from "../common/api-prefix";
import { CircuitBreakerService } from "../common/circuit-breaker/circuit-breaker.service";
import { withTimeout } from "../utils/timeout.utils";
import { DEFAULT_HELLOASSO_API_URL } from "./helloasso-api-urls";

export interface HelloAssoCredentials {
  clientId: string;
  clientSecret: string;
  organizationSlug: string;
}

interface TokenCacheEntry {
  token: string;
  expiresAt: number;
}

interface HelloAssoTokenResponse {
  access_token: string;
  expires_in: number;
}

export interface HelloAssoCheckoutIntent {
  id: number;
  redirectUrl: string;
  [key: string]: unknown;
}

/**
 * `GET /v5/organizations/{slug}/checkout-intents/{id}` (#404). `order` is
 * only present once the payment is authorized. Typed as `unknown` on purpose:
 * the caller validates every field it relies on (fail-closed).
 */
export interface HelloAssoCheckoutIntentDetail {
  id?: unknown;
  metadata?: unknown;
  order?: unknown;
}

/** `GET /v5/payments/{paymentId}` (#403), validated by the caller. */
export interface HelloAssoPaymentDetail {
  id?: unknown;
  amount?: unknown;
  state?: unknown;
  order?: unknown;
}

/** `GET /v5/orders/{orderId}` (#403), validated by the caller. */
export interface HelloAssoOrderDetail {
  id?: unknown;
  checkoutIntentId?: unknown;
}

/** `GET /v5/users/me/organizations` (#1582), validated before use. */
interface HelloAssoOrganization {
  organizationSlug?: unknown;
}

/** HelloAsso slugs (#404): never `.`/`/`, which would alter an API path. */
export const HELLOASSO_SLUG = /^[a-z0-9-]+$/;

/**
 * Notifications FFD-Connect needs: `Order` confirms a seat, `Payment`
 * releases it after a refund. Registered by type, which HelloAsso keeps next
 * to the account's main address: that one may belong to another tool.
 */
const NOTIFICATION_TYPES = ["Order", "Payment"] as const;

/** Breaker scope while the organisation of a key is still unknown. */
const CONNECT_SCOPE = "connect";

/** HelloAsso ids are positive integers; other values never reach a URL. */
const NUMERIC_ID = /^[1-9]\d{0,17}$/;

const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Outcome of a read: `not_found` is a definitive answer (unknown id for this
 * organization); any other failure (network, 5xx, open circuit) throws.
 */
export type HelloAssoReadResult<T> =
  | { found: true; value: T }
  | { found: false };

/**
 * 404 (unknown id) and 403 (object of another organization) are ANSWERS, not
 * outages: they must never count as failures in the shared `helloasso`
 * circuit breaker, otherwise a caller naming non-existent ids could open it
 * and block every club's checkout.
 */
function isDefinitiveMiss(error: unknown): boolean {
  if (!axios.isAxiosError(error)) return false;
  const status = error.response?.status;
  return status === 404 || status === 403;
}

/** HelloAsso answered that it does not accept this clientId/clientSecret. */
export function isRejectedCredentials(error: unknown): boolean {
  if (!axios.isAxiosError(error)) return false;
  const status = error.response?.status;
  return status === 400 || status === 401;
}

@Injectable()
export class HelloAssoService {
  private readonly logger = new Logger(HelloAssoService.name);
  /** Cache des tokens par clientId pour éviter de redemander un token à chaque requête */
  private readonly tokenCache = new Map<string, TokenCacheEntry>();
  private readonly apiUrl: string;

  constructor(
    private readonly circuitBreakerService: CircuitBreakerService,
    configService: ConfigService,
  ) {
    this.apiUrl =
      configService.get<string>("HELLOASSO_API_URL") ??
      DEFAULT_HELLOASSO_API_URL;
  }

  /**
   * Get OAuth token for HelloAsso API using club credentials
   */
  private async getAccessToken(
    credentials: HelloAssoCredentials,
  ): Promise<string> {
    const cacheKey = this.tokenCacheKey(credentials);
    const cached = this.tokenCache.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      return cached.token;
    }

    try {
      const outcome = await this.circuitBreakerService.fire(
        "helloasso",
        async (): Promise<
          | { ok: true; data: HelloAssoTokenResponse }
          | { ok: false; error: unknown }
        > => {
          try {
            const response = await withTimeout(
              axios.post<HelloAssoTokenResponse>(
                `${this.apiUrl}/oauth2/token`,
                new URLSearchParams({
                  grant_type: "client_credentials",
                  client_id: credentials.clientId,
                  client_secret: credentials.clientSecret,
                }),
                {
                  headers: {
                    "Content-Type": "application/x-www-form-urlencoded",
                  },
                },
              ),
              REQUEST_TIMEOUT_MS,
              "HelloAsso.getAccessToken",
            );
            return { ok: true, data: response.data };
          } catch (error) {
            // Rejected credentials (400/401) are this club's answer, not a
            // HelloAsso outage: never counted by the breaker.
            if (isRejectedCredentials(error)) return { ok: false, error };
            throw error;
          }
        },
        this.breakerScope(credentials),
      );
      if (!outcome.ok) throw outcome.error;

      const token = outcome.data.access_token;
      const expiresAt = Date.now() + outcome.data.expires_in * 1000 - 60000; // Buffer 1 min
      this.tokenCache.set(cacheKey, { token, expiresAt });
      return token;
    } catch (error) {
      // Never log the axios error itself: its config carries the client secret.
      this.logger.error(
        `Failed to get HelloAsso access token (${axios.isAxiosError(error) ? (error.response?.status ?? error.code) : "unknown"})`,
      );
      throw error;
    }
  }

  /**
   * Keyed on the secret too: a club registering another club's clientId
   * with a wrong secret never gets that club's cached token.
   */
  private tokenCacheKey(credentials: HelloAssoCredentials): string {
    return `${credentials.clientId}:${createHash("sha256").update(credentials.clientSecret).digest("hex")}`;
  }

  /**
   * A 401 on an API call means HelloAsso no longer accepts the cached token
   * (revoked before its expiry, credentials rotated): drop it so the next
   * call re-authenticates instead of failing until the expiry (#610).
   */
  private forgetTokenOnUnauthorized(
    credentials: HelloAssoCredentials,
    error: unknown,
  ): void {
    if (axios.isAxiosError(error) && error.response?.status === 401) {
      this.tokenCache.delete(this.tokenCacheKey(credentials));
    }
  }

  /**
   * Breaker scope (#404): one per HelloAsso organisation, so that one
   * club's outage, bad credentials or forged-notification traffic never opens
   * the breaker of the other clubs.
   */
  private breakerScope(credentials: HelloAssoCredentials): string {
    return credentials.organizationSlug || CONNECT_SCOPE;
  }

  private organizationUrl(credentials: HelloAssoCredentials): string {
    return `${this.apiUrl}/v5/organizations/${encodeURIComponent(credentials.organizationSlug)}`;
  }

  /**
   * Create a checkout intent for a seat booking using the club's HelloAsso account
   */
  async createCheckoutIntent(
    credentials: HelloAssoCredentials,
    appBaseUrl: string,
    params: {
      amount: number;
      label: string;
      consumerEmail: string;
      consumerFirstName: string;
      consumerLastName: string;
      metadata: Record<string, unknown>;
    },
  ) {
    const token = await this.getAccessToken(credentials);
    const returnBaseUrl = `${appBaseUrl}/${API_GLOBAL_PREFIX}/payment/return`;
    const body = {
      totalAmount: params.amount,
      initialAmount: params.amount,
      itemName: params.label,
      backUrl: `${returnBaseUrl}/back`,
      errorUrl: `${returnBaseUrl}/error`,
      returnUrl: `${returnBaseUrl}/success`,
      containsDonation: false,
      metadata: params.metadata,
    };
    const payer = {
      firstName: params.consumerFirstName,
      lastName: params.consumerLastName,
      email: params.consumerEmail,
    };
    const post = (data: object) =>
      withTimeout(
        axios.post<HelloAssoCheckoutIntent>(
          `${this.organizationUrl(credentials)}/checkout-intents`,
          data,
          { headers: { Authorization: `Bearer ${token}` } },
        ),
        REQUEST_TIMEOUT_MS,
        "HelloAsso.createCheckoutIntent",
      );

    try {
      const response = await this.circuitBreakerService.fire(
        "helloasso",
        () =>
          post({ ...body, payer }).catch((error: unknown) => {
            // HelloAsso refuses some payer names (digits, a single letter,
            // three identical letters…). The payer only prefills the payment
            // page: without it, the buyer types their name there.
            if (!axios.isAxiosError(error) || error.response?.status !== 400) {
              throw error;
            }
            this.logger.warn(
              "HelloAsso refused the checkout intent (400), retrying without the prefilled payer",
            );
            return post(body);
          }),
        this.breakerScope(credentials),
      );

      return response.data;
    } catch (error) {
      this.forgetTokenOnUnauthorized(credentials, error);
      this.logger.error(
        `Failed to create HelloAsso checkout intent (${axios.isAxiosError(error) ? (error.response?.status ?? error.code) : "unknown"})`,
      );
      throw error;
    }
  }

  /**
   * Authenticated GET on the HelloAsso API. 404/403 → `{ found: false }`,
   * resolved INSIDE the circuit breaker (not counted as a failure); network
   * errors, timeouts and 5xx throw and count.
   */
  private async get<T>(
    credentials: HelloAssoCredentials,
    url: string,
    label: string,
  ): Promise<HelloAssoReadResult<T>> {
    const token = await this.getAccessToken(credentials);
    try {
      return await this.circuitBreakerService.fire(
        "helloasso",
        async (): Promise<HelloAssoReadResult<T>> => {
          try {
            const response = await withTimeout(
              axios.get<T>(url, {
                headers: { Authorization: `Bearer ${token}` },
              }),
              REQUEST_TIMEOUT_MS,
              label,
            );
            return { found: true, value: response.data };
          } catch (error) {
            if (isDefinitiveMiss(error)) return { found: false };
            throw error;
          }
        },
        this.breakerScope(credentials),
      );
    } catch (error) {
      this.forgetTokenOnUnauthorized(credentials, error);
      this.logger.error(
        `${label} failed (${axios.isAxiosError(error) ? (error.response?.status ?? error.code) : "unknown"})`,
      );
      throw error;
    }
  }

  /**
   * Re-reads a checkout intent from HelloAsso (#404): the authoritative state
   * of a payment, whatever a notification claims. `order` is present only
   * once the payment is authorized.
   */
  async getCheckoutIntent(
    credentials: HelloAssoCredentials,
    checkoutIntentId: string,
  ): Promise<HelloAssoReadResult<HelloAssoCheckoutIntentDetail>> {
    if (!NUMERIC_ID.test(checkoutIntentId)) return { found: false };
    return this.get<HelloAssoCheckoutIntentDetail>(
      credentials,
      `${this.organizationUrl(credentials)}/checkout-intents/${checkoutIntentId}`,
      "HelloAsso.getCheckoutIntent",
    );
  }
  /**
   * Re-reads a payment from HelloAsso (#403): its current state (Authorized,
   * Refunded, Contested…) whatever a notification claims.
   */
  async getPayment(
    credentials: HelloAssoCredentials,
    paymentId: string,
  ): Promise<HelloAssoReadResult<HelloAssoPaymentDetail>> {
    if (!NUMERIC_ID.test(paymentId)) return { found: false };
    return this.get<HelloAssoPaymentDetail>(
      credentials,
      `${this.apiUrl}/v5/payments/${paymentId}`,
      "HelloAsso.getPayment",
    );
  }

  /**
   * Organisations a key gives access to (#1582): one for a key created by an
   * association. Empty when HelloAsso does not tell. Throws the axios error
   * of a rejected key (`isRejectedCredentials`) or of an outage.
   */
  async listOrganizationSlugs(
    clientId: string,
    clientSecret: string,
  ): Promise<string[]> {
    const result = await this.get<(HelloAssoOrganization | null)[]>(
      { clientId, clientSecret, organizationSlug: "" },
      `${this.apiUrl}/v5/users/me/organizations`,
      "HelloAsso.listOrganizations",
    );
    if (!result.found || !Array.isArray(result.value)) return [];
    return result.value
      .map((organization) => organization?.organizationSlug)
      .filter(
        (slug): slug is string =>
          typeof slug === "string" && HELLOASSO_SLUG.test(slug),
      );
  }

  /** Whether HelloAsso knows this organisation and lets the key read it. */
  async organizationExists(
    credentials: HelloAssoCredentials,
  ): Promise<boolean> {
    const result = await this.get<unknown>(
      credentials,
      this.organizationUrl(credentials),
      "HelloAsso.getOrganization",
    );
    return result.found;
  }

  /**
   * Registers `url` for the notifications of the club's account (#1582).
   * Never throws: `false` means the club has to enter it on HelloAsso.
   */
  async registerNotificationUrl(
    credentials: HelloAssoCredentials,
    url: string,
  ): Promise<boolean> {
    return this.forEachNotificationType(
      credentials,
      "HelloAsso.registerNotificationUrl",
      (endpoint, headers, notificationType) =>
        axios.put(endpoint, { url, notificationType }, { headers }),
    );
  }

  /** Stops the notifications registered above. Never throws. */
  async removeNotificationUrl(
    credentials: HelloAssoCredentials,
  ): Promise<boolean> {
    return this.forEachNotificationType(
      credentials,
      "HelloAsso.removeNotificationUrl",
      (endpoint, headers, notificationType) =>
        axios.delete(endpoint, { headers, params: { notificationType } }),
    );
  }

  /**
   * Outside the circuit breaker on purpose: a refusal here (right missing on
   * the key) says nothing about HelloAsso's health and must not stop sales.
   */
  private async forEachNotificationType(
    credentials: HelloAssoCredentials,
    label: string,
    call: (
      endpoint: string,
      headers: Record<string, string>,
      notificationType: (typeof NOTIFICATION_TYPES)[number],
    ) => Promise<unknown>,
  ): Promise<boolean> {
    const endpoint = `${this.apiUrl}/v5/partners/me/api-notifications/organizations/${encodeURIComponent(credentials.organizationSlug)}`;
    try {
      const token = await this.getAccessToken(credentials);
      await Promise.all(
        NOTIFICATION_TYPES.map((notificationType) =>
          withTimeout(
            call(
              endpoint,
              { Authorization: `Bearer ${token}` },
              notificationType,
            ),
            REQUEST_TIMEOUT_MS,
            label,
          ),
        ),
      );
      return true;
    } catch (error) {
      this.forgetTokenOnUnauthorized(credentials, error);
      this.logger.warn(
        `${label} failed (${axios.isAxiosError(error) ? (error.response?.status ?? error.code) : "unknown"})`,
      );
      return false;
    }
  }

  /** Re-reads an order from HelloAsso (#403), e.g. for its checkout intent id. */
  async getOrder(
    credentials: HelloAssoCredentials,
    orderId: string,
  ): Promise<HelloAssoReadResult<HelloAssoOrderDetail>> {
    if (!NUMERIC_ID.test(orderId)) return { found: false };
    return this.get<HelloAssoOrderDetail>(
      credentials,
      `${this.apiUrl}/v5/orders/${orderId}`,
      "HelloAsso.getOrder",
    );
  }
}

import {
  HttpException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import * as Sentry from "@sentry/nestjs";
import { CircuitBreakerService } from "../../common/circuit-breaker/circuit-breaker.service";
import { withTimeout } from "../../utils/timeout.utils";
import {
  GoogleWalletCredentials,
  loadGoogleWalletConfig,
} from "./google-wallet.config";
import {
  buildGoogleWalletClass,
  ErasedGoogleWalletObject,
  GoogleWalletObject,
} from "./google-wallet-pass";

export const GOOGLE_WALLET_UNAVAILABLE_MESSAGE =
  "L'ajout à Google Wallet est momentanément indisponible";

export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_WALLET_API =
  "https://walletobjects.googleapis.com/walletobjects/v1";
export const GOOGLE_WALLET_SAVE_URL = "https://pay.google.com/gp/v/save";
const SCOPE = "https://www.googleapis.com/auth/wallet_object.issuer";

/** Budget for the whole exchange (token, then up to four short calls). */
const TIMEOUT_MS = 10_000;

const objectPath = ({ id }: { id: string }) =>
  `genericObject/${encodeURIComponent(id)}`;

/** Carries only the step and the status, never what was sent or answered. */
class GoogleWalletApiError extends Error {
  constructor(
    step: string,
    readonly status: number,
  ) {
    super(`Google Wallet ${step} answered ${status}`);
    this.name = "GoogleWalletApiError";
  }
}

/**
 * Google Wallet API (#165): stores a license pass at Google and signs the
 * link that adds it to the holder's wallet. Disabled, with the backend still
 * booting, while a `WALLET_GOOGLE_*` variable is missing or invalid.
 */
@Injectable()
export class GoogleWalletClient {
  private readonly logger = new Logger(GoogleWalletClient.name);
  private readonly credentials: GoogleWalletCredentials | null;

  constructor(
    configService: ConfigService,
    private readonly circuitBreaker: CircuitBreakerService,
    private readonly jwtService: JwtService,
  ) {
    const config = loadGoogleWalletConfig((key) =>
      configService.get<string>(key),
    );
    this.credentials = config.enabled ? config.credentials : null;
    if (!config.enabled) {
      const message = `Google Wallet pass disabled: ${config.reason}`;
      if (config.notConfigured) this.logger.log(message);
      else this.logger.warn(message);
    }
  }

  get issuerId(): string | null {
    return this.credentials?.issuerId ?? null;
  }

  /**
   * Creates or replaces the pass at Google, then returns the "Save to Google
   * Wallet" link. 503 when Google fails, is too slow, or refuses the pass.
   */
  async createSaveUrl(object: GoogleWalletObject): Promise<string> {
    const credentials = this.credentials;
    if (!credentials) {
      throw new ServiceUnavailableException(GOOGLE_WALLET_UNAVAILABLE_MESSAGE);
    }
    try {
      await this.guarded((signal) =>
        this.storeObject(credentials, object, signal),
      );
      return this.signSaveUrl(credentials, object);
    } catch (error) {
      // An open breaker was already reported when its failures happened.
      if (!(error instanceof HttpException)) {
        // 503s are not forwarded to Sentry by the global filter.
        Sentry.captureException(error);
        this.logger.error(
          error instanceof Error ? error.message : "Google Wallet failed",
        );
      }
      throw new ServiceUnavailableException(GOOGLE_WALLET_UNAVAILABLE_MESSAGE);
    }
  }

  /**
   * Overwrites a stored pass with its emptied version. A pass that was never
   * added (404) is fine; any other failure is thrown to the caller.
   */
  async overwriteStoredPass(object: ErasedGoogleWalletObject): Promise<void> {
    const credentials = this.credentials;
    if (!credentials) return;
    await this.guarded(async (signal) => {
      const send = await this.openSession(credentials, signal);
      const { ok, status } = await send("PUT", objectPath(object), object);
      if (!ok && status !== 404) {
        throw new GoogleWalletApiError("object update", status);
      }
    });
  }

  private guarded(
    exchange: (signal: AbortSignal) => Promise<void>,
  ): Promise<void> {
    return this.circuitBreaker.fire("google-wallet", () =>
      withTimeout(
        exchange(AbortSignal.timeout(TIMEOUT_MS)),
        TIMEOUT_MS,
        "google-wallet",
      ),
    );
  }

  private async openSession(
    credentials: GoogleWalletCredentials,
    signal: AbortSignal,
  ) {
    const token = await this.fetchAccessToken(credentials, signal);
    return (method: "POST" | "PUT", path: string, body: object) =>
      fetch(`${GOOGLE_WALLET_API}/${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal,
      });
  }

  private async storeObject(
    credentials: GoogleWalletCredentials,
    object: GoogleWalletObject,
    signal: AbortSignal,
  ): Promise<void> {
    const send = await this.openSession(credentials, signal);
    const replace = () => send("PUT", objectPath(object), object);

    const replaced = await replace();
    if (replaced.ok) return;
    if (replaced.status !== 404) {
      throw new GoogleWalletApiError("object update", replaced.status);
    }

    // First pass of this license: its class must exist (409: it already does).
    const passClass = await send(
      "POST",
      "genericClass",
      buildGoogleWalletClass(credentials.issuerId),
    );
    if (!passClass.ok && passClass.status !== 409) {
      throw new GoogleWalletApiError("class creation", passClass.status);
    }
    const created = await send("POST", "genericObject", object);
    if (created.ok) return;
    if (created.status !== 409) {
      throw new GoogleWalletApiError("object creation", created.status);
    }
    // Created meanwhile by a second tap: make sure it holds these values.
    const retried = await replace();
    if (!retried.ok) {
      throw new GoogleWalletApiError("object update", retried.status);
    }
  }

  /** OAuth 2.0 service account flow: a signed assertion for a short token. */
  private async fetchAccessToken(
    credentials: GoogleWalletCredentials,
    signal: AbortSignal,
  ): Promise<string> {
    const assertion = this.jwtService.sign(
      { scope: SCOPE },
      {
        algorithm: "RS256",
        privateKey: credentials.privateKey,
        issuer: credentials.clientEmail,
        audience: GOOGLE_TOKEN_URL,
        expiresIn: "5m",
      },
    );
    const response = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }),
      signal,
    });
    if (!response.ok) {
      throw new GoogleWalletApiError("authentication", response.status);
    }
    const { access_token } = (await response.json()) as {
      access_token?: string;
    };
    if (!access_token) throw new Error("Google Wallet token missing");
    return access_token;
  }

  /** The link names the stored pass: no personal data travels in the URL. */
  private signSaveUrl(
    credentials: GoogleWalletCredentials,
    { id, classId }: GoogleWalletObject,
  ): string {
    const token = this.jwtService.sign(
      {
        typ: "savetowallet",
        origins: [],
        payload: { genericObjects: [{ id, classId }] },
      },
      {
        algorithm: "RS256",
        privateKey: credentials.privateKey,
        issuer: credentials.clientEmail,
        audience: "google",
      },
    );
    return `${GOOGLE_WALLET_SAVE_URL}/${token}`;
  }
}

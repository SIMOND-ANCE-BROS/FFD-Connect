import { HttpService } from "@nestjs/axios";
import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import axios from "axios";
import { firstValueFrom } from "rxjs";
import { CircuitBreakerService } from "../../common/circuit-breaker/circuit-breaker.service";
import { withTimeout } from "../../utils/timeout.utils";
import { DEFAULT_WDSF_V2_URL } from "../wdsf.service";

const REQUEST_TIMEOUT_MS = 12_000;
/** Longest `Retry-After` honoured in place; beyond it the call fails. */
const MAX_RETRY_AFTER_MS = 5_000;

/**
 * Documented limits per token: 3 filtered lists/s and 20 detail reads/s.
 * Kept below them, the licence lookups share the same token.
 * @see https://github.com/jaykay-design/WDSF-API/wiki/Rate-limiting
 */
const MIN_INTERVAL_MS = { list: 400, detail: 70 } as const;

export type WdsfReadKind = keyof typeof MIN_INTERVAL_MS;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function retryAfterMs(error: unknown): number | null {
  if (!axios.isAxiosError(error) || error.response?.status !== 429) return null;
  const seconds = Number(error.response.headers["retry-after"] ?? 1);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : 1000;
  return ms <= MAX_RETRY_AFTER_MS ? ms : null;
}

/** Paced reads of the WDSF API v2 (calendar and rankings, #1185, #1186). */
@Injectable()
export class WdsfApiClient {
  private readonly nextSlot: Record<WdsfReadKind, number> = {
    list: 0,
    detail: 0,
  };

  constructor(
    private readonly configService: ConfigService,
    private readonly httpService: HttpService,
    private readonly circuitBreakerService: CircuitBreakerService,
  ) {}

  /**
   * @param types media type names, e.g. `competitions` for
   *   `application/vnd.worlddancesport.competitions+json`.
   */
  async get(
    kind: WdsfReadKind,
    path: string,
    types: readonly string[],
    params: Record<string, string | number> = {},
  ): Promise<unknown> {
    const apiKey = this.configService.get<string>("WDSF_API_KEY")?.trim();
    if (!apiKey) {
      throw new ServiceUnavailableException("WDSF_API_KEY is not configured");
    }
    const url = `${this.baseUrl()}${path}`;
    const headers = {
      "X-WDSF-API-KEY": apiKey,
      Accept: types
        .map((type) => `application/vnd.worlddancesport.${type}+json`)
        .join(", "),
    };
    const send = async () => {
      const response = await withTimeout(
        firstValueFrom(
          this.httpService.get<unknown>(url, {
            headers,
            params,
            timeout: REQUEST_TIMEOUT_MS,
          }),
        ),
        REQUEST_TIMEOUT_MS,
        "wdsf",
      );
      return response.data;
    };

    await this.waitForSlot(kind);
    return this.circuitBreakerService.fire("wdsf-events", async () => {
      try {
        return await send();
      } catch (error: unknown) {
        const wait = retryAfterMs(error);
        if (wait === null) throw error;
        await sleep(wait);
        await this.waitForSlot(kind);
        return send();
      }
    });
  }

  /** Unset or blank falls back to the default address. */
  private baseUrl(): string {
    const url = this.configService.get<string>("WDSF_API_V2_URL")?.trim();
    if (url) return url;
    return DEFAULT_WDSF_V2_URL;
  }

  /** Spaces the requests of a kind, whoever asks for them. */
  private async waitForSlot(kind: WdsfReadKind): Promise<void> {
    const now = Date.now();
    const slot = Math.max(now, this.nextSlot[kind]);
    this.nextSlot[kind] = slot + MIN_INTERVAL_MS[kind];
    if (slot > now) await sleep(slot - now);
  }
}

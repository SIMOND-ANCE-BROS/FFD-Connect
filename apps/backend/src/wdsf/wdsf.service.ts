import { HttpService } from "@nestjs/axios";
import {
  HttpException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { firstValueFrom } from "rxjs";

import { CircuitBreakerService } from "../common/circuit-breaker/circuit-breaker.service";
import { WdsfAthleteResponse } from "./interfaces/wdsf-athlete.interface";
import { parsePersonsToAthlete } from "./wdsf.utils";

/**
 * Default endpoints when WDSF_API_V1_URL / WDSF_API_V2_URL are unset or empty.
 * v2 is the current API; v1 is retired by WDSF two years after the v2 release
 * (announced 2026-12) and only serves as a fallback here.
 * @see https://github.com/jaykay-design/WDSF-API/wiki/Accessing-the-service
 */
const DEFAULT_WDSF_V1_URL = "https://services.worlddancesport.org/api/1";
export const DEFAULT_WDSF_V2_URL = "https://api.wdsf.org/api/2";

/** Accept header pour la liste de personnes (doc: https://github.com/jaykay-design/WDSF-API/wiki/Media-Types#applicationvndworlddancesportpersons) */
const WDSF_ACCEPT_PERSONS_JSON = "application/vnd.worlddancesport.persons+json";
/** Accept pour une seule personne (application/vnd.worlddancesport.person) — certains endpoints renvoient ce type */
const WDSF_ACCEPT_PERSON_JSON = "application/vnd.worlddancesport.person+json";
/** Valeur utilisée pour les requêtes : on accepte les deux formats. */
const WDSF_ACCEPT = `${WDSF_ACCEPT_PERSONS_JSON}, ${WDSF_ACCEPT_PERSON_JSON}`;
/** Pour l'API v1, la doc indique "Accept: application/json" pour le JSON (obligatoire). */
const WDSF_ACCEPT_V1 = "application/json";

/** One way to reach the WDSF API: endpoint + auth headers. */
interface WdsfEndpoint {
  label: "v1" | "v2";
  baseUrl: string;
  headers: Record<string, string>;
}

@Injectable()
export class WdsfService {
  private readonly logger = new Logger(WdsfService.name);

  constructor(
    private configService: ConfigService,
    private httpService: HttpService,
    private circuitBreakerService: CircuitBreakerService,
  ) {}

  /** Reads an optional URL variable; unset or blank falls back to the default. */
  private getUrl(key: string, fallback: string): string {
    const value = this.configService.get<string>(key)?.trim();
    if (value) return value;
    return fallback;
  }

  /**
   * API v2: header X-WDSF-API-KEY (token generated on https://my.wdsf.org/Account/Manage/Tokens).
   * Returns null when WDSF_API_KEY is not configured.
   */
  private getV2Endpoint(): WdsfEndpoint | null {
    const apiKey = this.configService.get<string>("WDSF_API_KEY")?.trim();
    if (!apiKey) return null;
    return {
      label: "v2",
      baseUrl: this.getUrl("WDSF_API_V2_URL", DEFAULT_WDSF_V2_URL),
      headers: { "X-WDSF-API-KEY": apiKey, Accept: WDSF_ACCEPT },
    };
  }

  /**
   * API v1: HTTP Basic Auth (Service Consumer account).
   * Returns null when WDSF_USERNAME / WDSF_PASSWORD are not configured.
   */
  private getV1Endpoint(): WdsfEndpoint | null {
    const username = this.configService.get<string>("WDSF_USERNAME")?.trim();
    const password = this.configService.get<string>("WDSF_PASSWORD");
    if (!username || !password?.trim()) return null;
    const auth = Buffer.from(`${username}:${password}`).toString("base64");
    return {
      label: "v1",
      baseUrl: this.getUrl("WDSF_API_V1_URL", DEFAULT_WDSF_V1_URL),
      headers: { Authorization: `Basic ${auth}`, Accept: WDSF_ACCEPT_V1 },
    };
  }

  /**
   * Picks the primary endpoint and its 404 fallback.
   * v2 is primary whenever WDSF_API_KEY is set; v1 is the fallback (or the
   * only path when no v2 token is configured).
   */
  private getEndpoints(): {
    primary: WdsfEndpoint;
    fallback: WdsfEndpoint | null;
  } {
    const v2 = this.getV2Endpoint();
    const v1 = this.getV1Endpoint();
    if (v2) return { primary: v2, fallback: v1 };
    if (v1) return { primary: v1, fallback: null };
    this.logger.error(
      "WDSF credentials not configured: set WDSF_API_KEY (v2 token) or WDSF_USERNAME + WDSF_PASSWORD (v1) in .env",
    );
    throw new ServiceUnavailableException(
      "Vérification WDSF indisponible. Contacter l’administrateur.",
    );
  }

  /**
   * Appelle l'API WDSF /person?min= (paramètre comme dans l'exemple officiel PHP).
   * @see https://github.com/jaykay-design/WDSF-API/blob/master/PHP/min.php
   */
  private async fetchPersonByMin(
    baseUrl: string,
    headers: Record<string, string>,
    min: string,
  ): Promise<unknown> {
    const url = `${baseUrl}/person?min=${encodeURIComponent(min)}`;
    const response = await this.circuitBreakerService.fire("wdsf", () =>
      firstValueFrom(
        this.httpService.get<
          | WdsfAthleteResponse[]
          | { persons?: unknown[]; data?: unknown[]; items?: unknown[] }
        >(url, { headers }),
      ),
    );
    return response.data;
  }

  /**
   * Récupère les informations d'un athlète WDSF par son numéro MIN (Member Identification Number).
   * Appelle l'API v2 en priorité ; si elle renvoie 404 et que les identifiants v1 sont
   * configurés, réessaie une fois avec l'API v1.
   */
  async getAthleteByMin(min: string) {
    const { primary, fallback } = this.getEndpoints();
    this.logger.debug(
      `WDSF request: GET ${primary.baseUrl}/person?min=${encodeURIComponent(min)} (${primary.label})`,
    );

    const tryFetch = async (
      endpoint: WdsfEndpoint,
    ): Promise<ReturnType<typeof parsePersonsToAthlete>> => {
      const data = await this.fetchPersonByMin(
        endpoint.baseUrl,
        endpoint.headers,
        min,
      );
      return parsePersonsToAthlete(data, min);
    };

    try {
      return await tryFetch(primary);
    } catch (error: unknown) {
      const status =
        error &&
        typeof error === "object" &&
        "response" in error &&
        error.response &&
        typeof error.response === "object" &&
        "status" in error.response
          ? (error.response as { status: number }).status
          : 0;

      if (status === 404 && fallback) {
        this.logger.log(
          `WDSF ${primary.label} returned 404 for MIN=${min}, retrying with API ${fallback.label} (${fallback.baseUrl})`,
        );
        try {
          return await tryFetch(fallback);
        } catch (fallbackError: unknown) {
          this.logWdsfFallbackError(fallback.label, min, fallbackError);
        }
      }

      const errorMessage =
        error instanceof Error ? error.message : "Unknown error";
      this.logger.error(`WDSF API Error: ${errorMessage}`);
      if (
        error &&
        typeof error === "object" &&
        "response" in error &&
        error.response &&
        typeof error.response === "object" &&
        "status" in error.response &&
        "data" in error.response
      ) {
        const axiosResponse = error.response as {
          data: unknown;
          status: number;
        };
        this.logger.warn(
          `WDSF API response: status=${axiosResponse.status} data=${JSON.stringify(axiosResponse.data).slice(0, 500)}`,
        );
        throw new HttpException(
          axiosResponse.status === 404
            ? {
                message: "Numéro MIN invalide ou introuvable.",
                code: "WDSF_ATHLETE_NOT_FOUND",
              }
            : (axiosResponse.data as string | Record<string, unknown>),
          axiosResponse.status,
        );
      }
      throw error;
    }
  }

  /**
   * Log détaillé en cas d'échec du fallback (réseau, 401, etc.)
   */
  private logWdsfFallbackError(
    apiLabel: string,
    min: string,
    err: unknown,
  ): void {
    const res =
      err && typeof err === "object" && "response" in err
        ? (err as { response?: { status?: number; data?: unknown } }).response
        : undefined;
    const status = res?.status;
    const dataSnippet =
      res?.data != null
        ? typeof res.data === "string"
          ? res.data.slice(0, 200)
          : JSON.stringify(res.data).slice(0, 200)
        : "";
    const msg = err instanceof Error ? err.message : String(err);
    const code =
      err && typeof err === "object" && "code" in err
        ? (err as { code: string }).code
        : "";
    if (status === 401) {
      this.logger.warn(
        `WDSF ${apiLabel} fallback: 401 Unauthorized. Vérifiez les identifiants dans .env (v1: https://sso.wdsf.org/Register/Account/ServiceConsumer, v2: https://my.wdsf.org/Account/Manage/Tokens). MIN=${min}`,
      );
    } else {
      this.logger.warn(
        `WDSF ${apiLabel} fallback failed for MIN=${min}: status=${status ?? "n/a"} code=${code || "n/a"} message=${msg} body=${dataSnippet}`,
      );
    }
  }
}

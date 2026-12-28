import { HttpService } from "@nestjs/axios";
import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { AxiosResponse } from "axios";
import { firstValueFrom } from "rxjs";
import { CircuitBreakerService } from "../../common/circuit-breaker/circuit-breaker.service";
import { withTimeout } from "../../utils/timeout.utils";

const LINK_TIMEOUT_MS = 10_000;

/** Upper bound of one answer (a results file is a few hundred kB at most). */
const MAX_LINK_BYTES = 5_000_000;

/** State of an entry in the linked extranet. */
export type FederationEntryStatus = "in" | "pending" | "out" | "none";

export interface FederationEntryAnswer {
  status: FederationEntryStatus;
  /** 0 until the entries are closed. */
  bib: number;
}

/** One entry, without any name: `GET …/etats.json`. */
export interface FederationEntryState {
  /** Name of the event, as the extranet writes it. */
  event: string;
  licences: string[];
  status: Exclude<FederationEntryStatus, "none">;
  bib: number;
}

export interface FederationEntryRequest {
  licence: string;
  event: string;
  wanted: boolean;
  /** Licence number of the partner, when they have an account. */
  partner?: string;
  partnerName?: string;
}

/**
 * The trial extranet the app can be linked to (`extranet/` in the
 * danceresults repository): invented data only. Off unless both
 * `FFD_API_PASSWORD` and `FFD_LINK_SECRET` are set, and always off towards
 * the federation's own sites: nothing may be written there without its
 * written agreement.
 */
@Injectable()
export class FederationLinkClient {
  constructor(
    private readonly http: HttpService,
    private readonly config: ConfigService,
    private readonly breaker: CircuitBreakerService,
  ) {}

  isEnabled(): boolean {
    const password = this.config.get<string>("ffd.apiPassword");
    const secret = this.config.get<string>("ffd.linkSecret");
    if (!password || !secret) return false;
    const host = this.hostname();
    return (
      host !== null && host !== "ffdanse.fr" && !host.endsWith(".ffdanse.fr")
    );
  }

  /** Enters or withdraws a dancer; the extranet applies its own rules. */
  async submitEntry(
    competition: string,
    request: FederationEntryRequest,
  ): Promise<FederationEntryAnswer> {
    const response = await this.send<
      Partial<FederationEntryAnswer> & { error?: string }
    >("POST", competition, "inscriptions", {
      version: 1,
      source: "FFD Connect",
      ...request,
    });
    if (response.status === 409) {
      // A refusal is a sentence written for the dancer.
      throw new BadRequestException(
        response.data.error ?? "L'extranet a refusé cette inscription.",
      );
    }
    const { status, bib } = response.data;
    if (response.status !== 200 || !status) {
      throw new ServiceUnavailableException(
        "L'extranet ne répond pas comme prévu. Réessayez dans un instant.",
      );
    }
    return { status, bib: bib ?? 0 };
  }

  /** Every entry of a competition, or null when the extranet has none. */
  async entryStates(
    competition: string,
  ): Promise<FederationEntryState[] | null> {
    const response = await this.send<{
      version?: number;
      entries?: FederationEntryState[];
    }>("GET", competition, "etats.json");
    if (response.status === 404 || response.status === 409) return null;
    if (response.data.version !== 1 || !Array.isArray(response.data.entries)) {
      throw new Error(`Unreadable entries of ${competition}`);
    }
    return response.data.entries;
  }

  /** The results in the format of the results import (CSV). */
  async resultsCsv(competition: string): Promise<string | null> {
    const response = await this.send<string>(
      "GET",
      competition,
      "resultats.csv",
    );
    return response.status === 200 && typeof response.data === "string"
      ? response.data
      : null;
  }

  private hostname(): string | null {
    try {
      return new URL(this.config.get<string>("ffd.apiBaseUrl") ?? "").hostname
        .toLowerCase()
        .replace(/\.$/, "");
    } catch {
      return null;
    }
  }

  /** A 4xx answer is returned; an outage throws and counts on the breaker. */
  private async send<T>(
    method: "GET" | "POST",
    competition: string,
    path: string,
    body?: object,
  ): Promise<AxiosResponse<T>> {
    if (!this.isEnabled()) {
      throw new ServiceUnavailableException("Aucun extranet n'est relié.");
    }
    const base = new URL(this.config.getOrThrow<string>("ffd.apiBaseUrl"));
    const password = this.config.getOrThrow<string>("ffd.apiPassword");
    return this.breaker.fire("federation-link", () =>
      withTimeout(
        firstValueFrom(
          this.http.request<T>({
            method,
            url: `${base.origin}/api/flux/competitions/${encodeURIComponent(competition)}/${path}`,
            data: body,
            headers: {
              Authorization: `Basic ${Buffer.from(`ffd-connect:${password}`).toString("base64")}`,
            },
            // Never follow a redirect: the password would go with it.
            maxRedirects: 0,
            maxContentLength: MAX_LINK_BYTES,
            timeout: LINK_TIMEOUT_MS,
            validateStatus: (status) =>
              status === 200 || status === 404 || status === 409,
          }),
        ),
        LINK_TIMEOUT_MS,
        "federation-link",
      ),
    );
  }
}

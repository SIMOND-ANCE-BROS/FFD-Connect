import { HttpService } from "@nestjs/axios";
import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { firstValueFrom } from "rxjs";
import { getErrorMessage } from "../../utils/error.utils";
import {
  FFDCompetitionItem,
  FFDResponse,
} from "../interfaces/ffd-competition.interface";
import {
  FfdDocumentHttpError,
  FfdDocumentTooLargeError,
  MAX_FFD_DOCUMENT_BYTES,
} from "./competition-events-deduction.service";

/** Reads the federal calendar (competitions, other events) and its documents. */
@Injectable()
export class FfdApiClient {
  private readonly logger = new Logger(FfdApiClient.name);

  // The FFD API sits behind a JS/cookie anti-bot ("bot_mitigation_cookie"):
  // the first request returns an HTML page that redirects to
  // /redirect_<token>====/<path> and sets the cookie. Following that redirect
  // validates the cookie; subsequent requests carrying it return real JSON.
  private readonly USER_AGENT =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
  private readonly FFD_MAX_HOPS = 12;
  private readonly FFD_DOCUMENT_TIMEOUT_MS = 20_000;
  private botCookie: string | null = null;

  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
  ) {}

  private get itemsPerPage(): number {
    return this.configService.get<number>("ffd.itemsPerPage") ?? 50;
  }

  private listUrl(categoryTitle: string | null, page: number): string {
    const baseUrl = this.configService.get<string>("ffd.apiBaseUrl") ?? "";
    const apiPath = this.configService.get<string>("ffd.apiPath") ?? "";
    const danceFamilies = encodeURIComponent(
      this.configService.get<string>("ffd.danceFamilies") ?? "",
    );
    const category =
      categoryTitle === null
        ? ""
        : `&type.eventCategories.title=${encodeURIComponent(categoryTitle)}`;

    // Newest first, and NO `displayInAgenda`/`upcomingDate` filter so PAST
    // competitions are returned too (the agenda feed only exposes upcoming).
    return `${baseUrl}${apiPath}?dance.subDanceFamilies.danceFamilies.slug%5B%5D=${danceFamilies}${category}&order%5BstartAt%5D=desc&page=${page}&itemsPerPage=${this.itemsPerPage}`;
  }

  /**
   * Entries of one category of the calendar (null: all) across pages (newest first),
   * bounded by `maxPages` rather than pulling the whole history every sync.
   * `complete` is false when that bound cut the list.
   */
  async list(
    categoryTitle: string | null,
    maxPages: number,
  ): Promise<{ items: FFDCompetitionItem[]; complete: boolean }> {
    const items: FFDCompetitionItem[] = [];
    for (let page = 1; page <= maxPages; page++) {
      const data = await this.ffdGet<FFDResponse>(
        this.listUrl(categoryTitle, page),
      );
      const members = data["hydra:member"];
      if (!Array.isArray(members)) {
        if (page === 1) {
          throw new Error(
            "FFD API returned no 'hydra:member' array (anti-bot challenge unresolved?)",
          );
        }
        return { items, complete: false };
      }
      items.push(...members);
      if (members.length < this.itemsPerPage) return { items, complete: true };
    }
    return { items, complete: false };
  }

  async details(ffdId: string): Promise<FFDCompetitionItem> {
    this.logger.debug(`Fetching details of: ${ffdId}`);
    const baseUrl = this.configService.get<string>("ffd.apiBaseUrl");
    const details = await this.ffdGet<FFDCompetitionItem>(`${baseUrl}${ffdId}`);
    if (!details.title) {
      throw new Error("Invalid competition data: missing title");
    }
    return details;
  }

  /**
   * GET an FFD API resource, transparently solving the bot-mitigation
   * challenge. The FFD WAF answers an un-cookied hit with a JS redirect
   * (200 text/html, `window.location → /redirect_<token>/…`) that sets a
   * cookie; following it returns a 307 that sets the *validated* cookie and
   * redirects back to the resource. axios does not carry Set-Cookie across
   * hops, so we follow both redirect kinds manually (maxRedirects: 0),
   * reusing the latest cookie, until the API returns real JSON. The cookie is
   * cached on the instance and reused for the list + every detail request.
   */
  private async ffdGet<T>(startUrl: string): Promise<T> {
    return this.ffdRequest<T>(startUrl, "json");
  }

  /**
   * Download an FFD document (circular PDF) through the same anti-bot flow as
   * the API: a plain request only gets the HTML redirect page.
   */
  async downloadDocument(url: string): Promise<Buffer> {
    try {
      return await this.ffdRequest<Buffer>(url, "binary");
    } catch (error: unknown) {
      // axios aborts the stream past maxContentLength with this message.
      if (getErrorMessage(error).includes("maxContentLength")) {
        throw new FfdDocumentTooLargeError(url);
      }
      throw error;
    }
  }

  private async ffdRequest<T>(
    startUrl: string,
    mode: "json" | "binary",
  ): Promise<T> {
    const baseUrl = this.configService.get<string>("ffd.apiBaseUrl") ?? "";
    let target = startUrl;

    for (let hop = 0; hop < this.FFD_MAX_HOPS; hop++) {
      const headers: Record<string, string> = {
        "User-Agent": this.USER_AGENT,
        Accept: "application/ld+json,application/json;q=0.9,*/*;q=0.8",
      };
      if (this.botCookie) {
        headers.Cookie = this.botCookie;
      }
      const authorization = this.authorizationFor(target, baseUrl);
      if (authorization) {
        headers.Authorization = authorization;
      }

      const response = await firstValueFrom(
        this.httpService.get<T>(target, {
          headers,
          validateStatus: () => true,
          maxRedirects: 0,
          ...(mode === "binary"
            ? {
                responseType: "arraybuffer" as const,
                // Streamed cap: the transfer is aborted past this size.
                maxContentLength: MAX_FFD_DOCUMENT_BYTES,
                timeout: this.FFD_DOCUMENT_TIMEOUT_MS,
              }
            : {}),
        }),
      );
      this.captureCookie(response.headers?.["set-cookie"]);

      const status = response.status;
      const location = response.headers?.["location"] as string | undefined;
      if (status >= 300 && status < 400 && location) {
        target = new URL(location, baseUrl).toString();
        continue;
      }

      if (mode === "binary") {
        const body = Buffer.from(response.data as unknown as ArrayBuffer);
        const jsRedirect = this.extractJsRedirect(
          body.subarray(0, 8192).toString("latin1"),
        );
        if (jsRedirect) {
          target = new URL(jsRedirect, baseUrl).toString();
          continue;
        }
        if (status >= 400) {
          throw new FfdDocumentHttpError(status);
        }
        return body as T;
      }

      const jsRedirect = this.extractJsRedirect(response.data);
      if (jsRedirect) {
        target = new URL(jsRedirect, baseUrl).toString();
        continue;
      }

      return response.data;
    }

    throw new Error(
      "FFD request exceeded max redirects (anti-bot challenge not resolved)",
    );
  }

  /**
   * Password of the trial extranet (`FFD_API_PASSWORD`), unset for the public
   * FFD API. Sent to the configured origin only: a redirect or a circular
   * hosted elsewhere must never receive it.
   */
  private authorizationFor(target: string, baseUrl: string): string | null {
    const password = this.configService.get<string>("ffd.apiPassword");
    if (!password || new URL(target).origin !== new URL(baseUrl).origin) {
      return null;
    }
    return `Basic ${Buffer.from(`ffd-connect:${password}`).toString("base64")}`;
  }

  private extractJsRedirect(data: unknown): string | null {
    if (typeof data !== "string" || !data.includes("/redirect_")) {
      return null;
    }
    const match = /window\.location\.href='([^']+)'/.exec(data);
    return match ? match[1] : null;
  }

  private captureCookie(setCookie: unknown): void {
    if (!Array.isArray(setCookie) || setCookie.length === 0) return;
    const jar = new Map<string, string>();
    if (this.botCookie) {
      for (const part of this.botCookie.split("; ")) {
        const eq = part.indexOf("=");
        if (eq > 0) jar.set(part.slice(0, eq), part.slice(eq + 1));
      }
    }
    for (const raw of setCookie as string[]) {
      const first = raw.split(";")[0];
      const eq = first.indexOf("=");
      if (eq > 0) {
        jar.set(first.slice(0, eq).trim(), first.slice(eq + 1).trim());
      }
    }
    this.botCookie = Array.from(jar.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }
}

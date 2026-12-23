import { Injectable, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHmac } from "node:crypto";
import type {
  WdsfCompetitionDto,
  WdsfEventResponseDto,
  WdsfEventsResponseDto,
  WdsfEventSummaryDto,
  WdsfPeriod,
  WdsfRankingRowDto,
  WdsfResultsResponseDto,
} from "../dto/wdsf-events.dto";
import { WdsfApiClient } from "./wdsf-api.client";
import {
  buildEvents,
  hasResults,
  toId,
  toRankingRow,
  toRows,
  type WdsfEvent,
} from "./wdsf-events.mapper";
import { WdsfSnapshotCache, type WdsfSnapshot } from "./wdsf-snapshot.cache";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Calendar window around today. */
const PAST_DAYS = 90;
const FUTURE_DAYS = 270;

const PAGE_SIZE = 500;
/** Bound of the calendar read, should the server cap pages far lower. */
const MAX_PAGES = 60;
/** Bound of a ranking; the largest WDSF opens stay below 500 entries. */
const MAX_PARTICIPANTS = 700;
const RANKING_WORKERS = 6;
/**
 * Rankings read at the same time, all users together. The endpoint is public
 * and a ranking takes hundreds of paced reads: beyond it, ask again later.
 */
const MAX_PARALLEL_RANKINGS = 3;

const PARTICIPANT_KINDS = ["couple", "single", "team"] as const;

/** Today's calendar day in Paris, shifted by `days`. */
function parisDay(days = 0): string {
  return new Date(Date.now() + days * DAY_MS).toLocaleDateString("en-CA", {
    timeZone: "Europe/Paris",
  });
}

function toSummary(event: WdsfEvent): WdsfEventSummaryDto {
  return {
    id: event.id,
    city: event.city,
    country: event.country,
    startDate: event.startDate,
    endDate: event.endDate,
    competitionCount: event.competitions.length,
    resultCount: event.competitions.filter((c) => hasResults(c.status)).length,
  };
}

/** WDSF calendar and rankings, read on demand from the API v2. */
@Injectable()
export class WdsfEventsQueryService {
  private runningRankings = 0;

  constructor(
    private readonly api: WdsfApiClient,
    private readonly cache: WdsfSnapshotCache,
    private readonly configService: ConfigService,
  ) {}

  async getEvents(period: WdsfPeriod): Promise<WdsfEventsResponseDto> {
    const calendar = await this.calendar();
    if (calendar.value === null) return { state: calendar.state, events: [] };
    const today = parisDay();
    const events =
      period === "past"
        ? calendar.value.filter((e) => e.endDate < today).reverse()
        : calendar.value.filter((e) => e.endDate >= today);
    return { state: "READY", events: events.map(toSummary) };
  }

  async getEvent(id: string): Promise<WdsfEventResponseDto> {
    const calendar = await this.calendar();
    if (calendar.value === null) return { state: calendar.state, event: null };
    const event = calendar.value.find((e) => e.id === id);
    if (!event) throw new NotFoundException("Événement WDSF introuvable");
    return {
      state: "READY",
      event: {
        ...toSummary(event),
        officialUrl: event.officialUrl,
        competitions: event.competitions,
      },
    };
  }

  /**
   * Final ranking. Only for a competition of the calendar window whose
   * results are out: an arbitrary id never reaches WDSF.
   */
  async getResults(competitionId: number): Promise<WdsfResultsResponseDto> {
    const calendar = await this.calendar();
    if (calendar.value === null) {
      return { state: calendar.state, competition: null, ranking: [] };
    }
    const competition = calendar.value
      .flatMap((event) => event.competitions)
      .find((c) => c.id === competitionId);
    if (!competition || !hasResults(competition.status)) {
      throw new NotFoundException("Classement WDSF introuvable");
    }
    const ranking = await this.ranking(competition);
    return {
      state: ranking.state,
      competition,
      ranking: ranking.value ?? [],
    };
  }

  private calendar(): Promise<WdsfSnapshot<WdsfEvent[]>> {
    return this.cache.read(
      "calendar",
      { freshMs: 3 * HOUR_MS, staleMs: 12 * HOUR_MS, keepMs: 7 * DAY_MS },
      () => this.loadCalendar(),
    );
  }

  private async loadCalendar(): Promise<WdsfEvent[]> {
    const from = parisDay(-PAST_DAYS);
    const to = parisDay(FUTURE_DAYS);
    const groups = toRows(
      await this.api.get("list", "/group", ["groups", "group"], {
        FromDate: from,
        ToDate: to,
      }),
    );

    const competitions = new Map<number, Record<string, unknown>>();
    for (let page = 0; page < MAX_PAGES; page++) {
      const rows = toRows(
        await this.api.get("list", "/competition", ["competitions"], {
          From: from,
          To: to,
          Page: page,
          PageSize: PAGE_SIZE,
        }),
      );
      const before = competitions.size;
      for (const row of rows) {
        const id = toId(row.id);
        if (id !== null) competitions.set(id, row);
      }
      // The API documents neither its largest page nor its first page number:
      // stop on a page bringing nothing new, page 1 excepted (it may repeat 0).
      if (rows.length === 0 || (competitions.size === before && page > 1)) {
        break;
      }
    }
    return buildEvents(groups, [...competitions.values()]);
  }

  private hiddenMins(): string[] {
    const raw = this.configService.get<string>("WDSF_HIDDEN_MINS") ?? "";
    return [...new Set(raw.split(",").map((min) => min.trim()))]
      .filter(Boolean)
      .sort();
  }

  private ranking(
    competition: WdsfCompetitionDto,
  ): Promise<WdsfSnapshot<WdsfRankingRowDto[]>> {
    const hidden = this.hiddenMins();
    // A new opposition changes the key: the copy naming the dancer is no
    // longer served. Keyed hash: the MINs cannot be guessed from the key.
    const secret = this.configService.get<string>("WDSF_API_KEY") ?? "";
    const version = createHmac("sha256", secret)
      .update(hidden.join(","))
      .digest("hex")
      .slice(0, 8);
    const final = competition.status === "RESULTS";
    return this.cache.read(
      `ranking:${competition.id}:${final ? "final" : "provisional"}#${version}`,
      {
        // Results are sometimes published a little after the status changes.
        freshMs: (rows) =>
          final && rows.length > 0 ? 7 * DAY_MS : 10 * MINUTE_MS,
        keepMs: 7 * DAY_MS,
        canStart: () => this.runningRankings < MAX_PARALLEL_RANKINGS,
      },
      async () => {
        this.runningRankings++;
        try {
          return await this.loadRanking(competition.id, new Set(hidden));
        } finally {
          this.runningRankings--;
        }
      },
    );
  }

  private async loadRanking(
    competitionId: number,
    hiddenMins: ReadonlySet<string>,
  ): Promise<WdsfRankingRowDto[]> {
    const participants = toRows(
      await this.api.get(
        "list",
        "/participant",
        PARTICIPANT_KINDS.map((kind) => `participants.${kind}`),
        { competitionId },
      ),
    );
    if (participants.length > MAX_PARTICIPANTS) {
      throw new Error(`too many participants (${participants.length})`);
    }
    const ids = participants.flatMap((p) => toId(p.id) ?? []);
    const rows: WdsfRankingRowDto[] = [];
    let next = 0;
    // The rank is only on the participant detail: one read each.
    const worker = async () => {
      while (next < ids.length) {
        const id = ids[next++];
        const detail = await this.api.get(
          "detail",
          `/participant/${id}`,
          PARTICIPANT_KINDS.map((kind) => `participant.${kind}`),
        );
        const row = toRankingRow(detail, hiddenMins);
        if (row) rows.push(row);
      }
    };
    try {
      await Promise.all(Array.from({ length: RANKING_WORKERS }, worker));
    } finally {
      // One failed read fails the ranking: the other workers stop there.
      next = ids.length;
    }
    return rows.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
  }
}

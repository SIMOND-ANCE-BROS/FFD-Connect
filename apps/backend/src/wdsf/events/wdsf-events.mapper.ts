import type {
  WdsfCompetitionDto,
  WdsfCompetitionStatus,
  WdsfRankingRowDto,
} from "../dto/wdsf-events.dto";

/** An event of the calendar with its competitions, as kept in cache. */
export interface WdsfEvent {
  id: string;
  city: string;
  country: string;
  startDate: string;
  endDate: string;
  officialUrl: string | null;
  competitions: WdsfCompetitionDto[];
}

export const HIDDEN_NAME = "Nom masqué";

type Raw = Record<string, unknown>;

/** Reads a WDSF list; anything else than an array of objects is an error. */
export function toRows(data: unknown): Raw[] {
  if (!Array.isArray(data)) throw new Error("WDSF list expected");
  return data.filter(
    (row): row is Raw => typeof row === "object" && row !== null,
  );
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Numbers are documented as "integer or string". */
export function toId(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const id = Number.parseInt(String(value), 10);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** Calendar day (YYYY-MM-DD) of a WDSF date, "" when unusable. */
export function toDay(value: unknown): string {
  return /^\d{4}-\d{2}-\d{2}/.exec(text(value))?.[0] ?? "";
}

function toStatus(value: unknown): WdsfCompetitionStatus {
  switch (value) {
    case "InProgress":
      return "LIVE";
    case "Processing":
      return "PROVISIONAL_RESULTS";
    case "Closed":
      return "RESULTS";
    case "Canceled":
      return "CANCELLED";
    case "Postponed":
    case "PostponedTBC":
      return "POSTPONED";
    default:
      return "SCHEDULED";
  }
}

export function hasResults(status: WdsfCompetitionStatus): boolean {
  return status === "RESULTS" || status === "PROVISIONAL_RESULTS";
}

const placeKey = (city: string, country: string) =>
  `${city}|${country}`.toLowerCase();

/**
 * Puts the competitions into their event. The competition list carries no
 * event id: they are matched by place and date. A competition matching no
 * event makes one of its own (place + day), without an official page.
 */
export function buildEvents(groups: Raw[], competitions: Raw[]): WdsfEvent[] {
  const byPlace = new Map<string, WdsfEvent[]>();
  for (const group of groups) {
    const id = toId(group.id);
    const startDate = toDay(group.startDate);
    if (id === null || !startDate) continue;
    const city = text(group.location);
    const country = text(group.country);
    const key = placeKey(city, country);
    const event: WdsfEvent = {
      id: String(id),
      city,
      country,
      startDate,
      endDate: toDay(group.endDate) || startDate,
      officialUrl: `https://www.worlddancesport.org/Events/${id}`,
      competitions: [],
    };
    byPlace.set(key, [...(byPlace.get(key) ?? []), event]);
  }

  const seen = new Set<number>();
  for (const raw of competitions) {
    const id = toId(raw.id);
    const date = toDay(raw.date);
    if (id === null || !date || seen.has(id)) continue;
    seen.add(id);
    const city = text(raw.location);
    const country = text(raw.country);
    const key = placeKey(city, country);
    const candidates = byPlace.get(key) ?? [];
    let event = candidates.find(
      (e) => e.startDate <= date && date <= e.endDate,
    );
    if (!event) {
      event = {
        id: `c${id}`,
        city,
        country,
        startDate: date,
        endDate: date,
        officialUrl: null,
        competitions: [],
      };
      byPlace.set(key, [...candidates, event]);
    }
    event.competitions.push({
      id,
      name: text(raw.name),
      date,
      discipline: text(raw.discipline),
      ageGroup: text(raw.age),
      type: text(raw.competitionType),
      status: toStatus(raw.status),
    });
  }

  return [...byPlace.values()]
    .flat()
    .filter((event) => event.competitions.length > 0)
    .map((event) => ({
      ...event,
      competitions: event.competitions.sort(
        (a, b) => a.date.localeCompare(b.date) || a.id - b.id,
      ),
    }))
    .sort(
      (a, b) =>
        a.startDate.localeCompare(b.startDate) || a.city.localeCompare(b.city),
    );
}

/**
 * One line of a ranking, or null when the participant is not ranked. Copied
 * field by field: WDSF also returns the MIN and the year of birth of each
 * athlete, which must neither be cached nor sent to the app (#1186).
 */
export function toRankingRow(
  data: unknown,
  hiddenMins: ReadonlySet<string>,
): WdsfRankingRowDto | null {
  if (typeof data !== "object" || data === null) return null;
  const raw = data as Raw;
  const id = toId(raw.id);
  const rank = toId(raw.rank);
  if (id === null || rank === null) return null;
  const athletes = Array.isArray(raw.athletes) ? (raw.athletes as Raw[]) : [];
  const mins = athletes.flatMap((athlete) => toId(athlete.min) ?? []);
  // Without a MIN an objection cannot be checked: no name is safer.
  const hidden =
    hiddenMins.size > 0 &&
    (mins.length === 0 || mins.some((min) => hiddenMins.has(String(min))));
  const name = text(raw.name) || text(raw.team);
  return {
    id,
    rank,
    name: hidden || !name ? HIDDEN_NAME : name,
    country: text(raw.country),
  };
}

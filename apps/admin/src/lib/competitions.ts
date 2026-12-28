import type {
  CompetitionListItemDto,
  CompetitionResultsStatusDto,
  ProgramEventDto,
} from '../api/generated/types.gen';
import { formatDiscipline } from '@ffd-connect/shared';
import { formatParisDay, parisDaysBetween, parseInstant } from './parisDate';

/** A competition as the back-office lists it. */
export interface CompetitionSummary {
  id: string;
  title: string;
  date: string;
  endDate: string | null;
  place: string | null;
  status: CompetitionListItemDto['status'];
}

/** Fields of `GET /competitions` (and `/competitions/:id`) the back-office shows. */
export type CompetitionFields = Pick<
  CompetitionListItemDto,
  'id' | 'title' | 'date' | 'endDate' | 'location' | 'city' | 'status'
>;

/**
 * Status shown for a competition. The stored one is written at creation and may
 * never follow the calendar (FFD sync), so the dates decide; a cancelled or
 * live competition stays so.
 */
export function shownCompetitionStatus(
  c: Pick<CompetitionFields, 'date' | 'endDate' | 'status'>,
  now: Date = new Date(),
): CompetitionFields['status'] {
  const first = parseInstant(c.date);
  if (c.status === 'CANCELLED' || c.status === 'LIVE' || !first) return c.status;
  const last = parseInstant(c.endDate) ?? first;
  if (parisDaysBetween(last, now) > 0) return 'PAST';
  return parisDaysBetween(first, now) >= 0 ? 'LIVE' : 'UPCOMING';
}

export function toCompetitionSummary(c: CompetitionFields): CompetitionSummary {
  const place = [c.location, c.city].filter((p): p is string => Boolean(p?.trim())).join(', ');
  return {
    id: c.id,
    title: c.title,
    date: c.date,
    endDate: c.endDate,
    place: place || null,
    status: shownCompetitionStatus(c),
  };
}

export const COMPETITION_STATUS_BADGES: Record<string, { label: string; color: string }> = {
  UPCOMING: { label: 'À venir', color: 'blue' },
  LIVE: { label: 'En cours', color: 'green' },
  PAST: { label: 'Terminée', color: 'gray' },
  CANCELLED: { label: 'Annulée', color: 'red' },
};

/** Held, and its last day is behind us in Paris: its results can be expected. */
export function isHeld(
  c: Pick<CompetitionSummary, 'date' | 'endDate' | 'status'>,
  now: Date = new Date(),
): boolean {
  const lastDay = parseInstant(c.endDate ?? c.date);
  return c.status !== 'CANCELLED' && lastDay !== null && parisDaysBetween(lastDay, now) > 0;
}

/** « 12/10/2026 », or « 12/10/2026 → 13/10/2026 » over several days; « — » when unknown. */
export function competitionDates(c: { date: string | null; endDate: string | null }): string {
  if (!c.date) return '—';
  const start = formatParisDay(c.date);
  const end = c.endDate ? formatParisDay(c.endDate) : start;
  return end === start ? start : `${start} → ${end}`;
}

/**
 * Name of an event, as the CSV `epreuve` column accepts it: speciality, age
 * group and, for a classifying event, level (« Latines Adultes Avancé »).
 */
export function eventLabel(
  event: Pick<ProgramEventDto, 'category' | 'ageGroup' | 'level'>,
): string {
  return [formatDiscipline(event.category), event.ageGroup, event.level]
    .filter((part): part is string => Boolean(part))
    .join(' ');
}

export type ResultsStatus = CompetitionResultsStatusDto['resultsStatus'];

/**
 * Whether the results of a competition are imported (#846). Red stays for
 * errors: a competition without results is not one.
 */
export const RESULTS_STATUS_BADGES: Record<ResultsStatus, { label: string; color: string }> = {
  COMPLETE: { label: 'Importés', color: 'green' },
  PARTIAL: { label: 'Partiels', color: 'yellow' },
  NONE: { label: 'Aucun', color: 'gray' },
};

/** « 2 épreuves sur 5 avec résultats », under the badge's label. */
export function resultsStatusDetail(
  s: Pick<CompetitionResultsStatusDto, 'eventCount' | 'eventsWithResults'>,
): string {
  if (s.eventCount === 0) return 'Aucune épreuve';
  const events = s.eventsWithResults > 1 ? 'épreuves' : 'épreuve';
  return `${s.eventsWithResults} ${events} sur ${s.eventCount} avec résultats`;
}

/** « Toutes les épreuves ont leurs résultats », « 2 épreuves sur 3 sans résultats » (one page). */
export function awaitingResultsLabel(
  s: Pick<CompetitionResultsStatusDto, 'eventCount' | 'eventsWithResults'>,
): string {
  const missing = s.eventCount - s.eventsWithResults;
  if (missing === 0) return 'Toutes les épreuves ont leurs résultats';
  return `${missing} ${missing > 1 ? 'épreuves' : 'épreuve'} sur ${s.eventCount} sans résultats`;
}

/** « Aucun résultat », « 1 résultat », « 12 résultats » (one event). */
export function resultCountLabel(count: number): string {
  if (count === 0) return 'Aucun résultat';
  return `${count} résultat${count > 1 ? 's' : ''}`;
}

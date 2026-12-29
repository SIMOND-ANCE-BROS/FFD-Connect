/**
 * Helpers purs pour les cartes de compétition (#297).
 * Extraits de CompetitionsScreen pour être testables.
 */

import { parisDayIndex } from "../../../utils/parisDay";

const PARIS_TZ = "Europe/Paris";

/**
 * Jours calendaires (Paris) avant la deadline d'inscription, si elle est dans
 * ≤14 jours. `0` = deadline aujourd'hui ("dernier jour"). Renvoie `null` si pas
 * de deadline, date invalide, jour déjà passé, ou > 14 jours.
 * @param now injectable pour les tests.
 */
export function getDeadlineDays(
  deadline: string | undefined | null,
  now: Date = new Date(),
): number | null {
  if (!deadline) return null;
  const dl = new Date(deadline);
  if (Number.isNaN(dl.getTime())) return null;
  const days = parisDayIndex(dl) - parisDayIndex(now);
  if (days < 0 || days > 14) return null;
  return days;
}

/**
 * Inscriptions encore ouvertes, avec la même règle que le backend
 * (`isRegistrationClosed`) : refusées une fois l'instant limite dépassé. Sans
 * date limite (ou date illisible), elles sont considérées ouvertes.
 * @param now injectable pour les tests.
 */
export function isRegistrationOpen(
  deadline: string | undefined | null,
  now: Date = new Date(),
): boolean {
  if (!deadline) return true;
  const limit = new Date(deadline).getTime();
  return Number.isNaN(limit) || now.getTime() <= limit;
}

/** Texte du compte à rebours (couleur gérée par l'appelant). */
export function deadlineLabel(days: number): string {
  return days === 0
    ? "Inscriptions : dernier jour !"
    : `Inscriptions : J-${days}`;
}

/** Fuseau du device (ou `PARIS_TZ` si indétectable → on n'affiche pas le label à tort). */
export function getDeviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || PARIS_TZ;
  } catch {
    return PARIS_TZ;
  }
}

/** true si le device n'est PAS à l'heure de Paris → afficher le label "heure de Paris". */
export function shouldShowParisLabel(
  deviceTz: string = getDeviceTimeZone(),
): boolean {
  return deviceTz !== PARIS_TZ;
}

/** Heure "HH:mm" TOUJOURS en heure de Paris (peu importe le fuseau du device). */
export function formatParisTime(dateIso: string): string {
  return new Date(dateIso).toLocaleTimeString("fr-FR", {
    timeZone: PARIS_TZ,
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Date longue en heure de Paris (évite le décalage de jour à l'étranger). */
export function formatParisDate(dateIso: string): string {
  return new Date(dateIso).toLocaleDateString("fr-FR", {
    timeZone: PARIS_TZ,
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

/** "5 mars 2027" with a short month, on the Paris calendar. */
export function formatParisShortDate(dateIso: string): string {
  const date = new Date(dateIso);
  if (Number.isNaN(date.getTime())) return dateIso;
  return date.toLocaleDateString("fr-FR", {
    timeZone: PARIS_TZ,
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** "5 mars 2027" or "Du 5 au 7 mars 2027", on the Paris calendar. */
export function formatParisRange(startIso: string, endIso?: string | null) {
  const format = (iso: string, options: Intl.DateTimeFormatOptions) =>
    new Date(iso).toLocaleDateString("fr-FR", {
      timeZone: PARIS_TZ,
      ...options,
    });
  const full = { day: "numeric", month: "long", year: "numeric" } as const;
  const start = format(startIso, full);
  const end = endIso ? format(endIso, full) : start;
  if (start === end) return start;
  const [, startMonth, startYear] = start.split(" ");
  const [, endMonth, endYear] = end.split(" ");
  let from: Intl.DateTimeFormatOptions = full;
  if (startYear === endYear) {
    from =
      startMonth === endMonth
        ? { day: "numeric" }
        : { day: "numeric", month: "long" };
  }
  return `Du ${format(startIso, from)} au ${end}`;
}

/**
 * Effective status of a competition, from its DATES and not from the stored
 * `status`, which can be stale (the FFD sync never moves it off `UPCOMING`).
 * Single source of truth for the tab filter and the card badge, so they never
 * disagree; same rule as the server's `period` filter.
 *
 *  - stored `LIVE` → kept;
 *  - last day over in Paris → `PAST`;
 *  - from the first to the last day in Paris → `LIVE` (#1471); a cancelled one
 *    is `UPCOMING` until its first day is over, then `PAST`;
 *  - otherwise → `UPCOMING`;
 *  - missing or invalid date → the stored status.
 *
 * @param now injectable for tests.
 */
export function getEffectiveCompetitionStatus(
  competition: CompetitionDates,
  now: Date = new Date(),
): string {
  const { status, date, endDate } = competition;
  if (status === "LIVE") return "LIVE";
  const first = dayIndex(date);
  if (first === null) return status;
  const today = parisDayIndex(now);
  if (first > today) return "UPCOMING";
  if (status === "CANCELLED") return first < today ? "PAST" : "UPCOMING";
  return Math.max(first, dayIndex(endDate) ?? first) < today ? "PAST" : "LIVE";
}

/**
 * Registrations are still offered: until the end of the first day in Paris
 * (the deadline itself is checked by the server), unless stored as `LIVE` or
 * cancelled (#1500).
 */
export function offersRegistration(
  competition: CompetitionDates,
  now: Date = new Date(),
): boolean {
  if (competition.status === "CANCELLED") return false;
  const first = dayIndex(competition.date);
  return (
    !["LIVE", "PAST"].includes(getShownCompetitionStatus(competition)) ||
    (competition.status !== "LIVE" &&
      first !== null &&
      first >= parisDayIndex(now))
  );
}

/**
 * Dates of a competition under way, with the opening time on its first day.
 * A date stored at midnight (Paris or UTC) carries no time.
 */
export function formatLiveDates(
  date: string,
  endDate?: string | null,
  now: Date = new Date(),
): string {
  const range = formatParisRange(date, endDate);
  const hasTime =
    formatParisTime(date) !== "00:00" && !/T00:00(:00(\.0+)?)?Z$/.test(date);
  return hasTime && dayIndex(date) === parisDayIndex(now)
    ? `${range}, ${formatParisTime(date)}`
    : range;
}

interface CompetitionDates {
  status: string;
  date?: string | null;
  endDate?: string | null;
}

function dayIndex(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const day = new Date(iso);
  return Number.isNaN(day.getTime()) ? null : parisDayIndex(day);
}

/**
 * Status shown on the competition page: the stored one may lag behind the
 * date, so a past competition offers its results (#652). Cancelled stays so.
 */
export function getShownCompetitionStatus(
  competition: CompetitionDates,
): string {
  return competition.status === "CANCELLED"
    ? "CANCELLED"
    : getEffectiveCompetitionStatus(competition);
}

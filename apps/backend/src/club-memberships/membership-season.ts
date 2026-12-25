import { toLicenseQrExpiry } from "../licenses/qr/license-qr";

/** First month (1-12) of a federation season (September 1, Europe/Paris). */
const SEASON_START_MONTH = 9;

/**
 * Season containing `now`, named by the year it starts in: 2027 runs from
 * 01/09/2027 to 31/08/2028 (same federation season as the licence, #250).
 */
export function currentSeason(now: Date = new Date()): number {
  // Paris calendar day: 00:30 on September 1 in Paris is still August in UTC.
  const [year, month] = toLicenseQrExpiry(now).split("-").map(Number);
  return month >= SEASON_START_MONTH ? year : year - 1;
}

/** « 2027-2028 », as shown to users. */
export const seasonLabel = (season: number): string =>
  `${season}-${season + 1}`;

/** A club prepares the season in progress or the next one, nothing else. */
export function isEditableSeason(
  season: number,
  now: Date = new Date(),
): boolean {
  const current = currentSeason(now);
  return season === current || season === current + 1;
}

/**
 * Competition level per discipline.
 *
 * The FFD competition level (Débutant, Intermédiaire, Avancé, International)
 * is held SEPARATELY for each discipline: a dancer can be Débutant in
 * Standard and International in Latin. It is not derived from the Passeport
 * Danse colours (`passportLevelLatin` / `passportLevelStandard`), which are a
 * distinct concept.
 *
 * Every level-dependent rule (eligibility, notifications, partnership
 * suggestions, solo teams…) must read the level through
 * {@link getCompetitionLevelForCategory} with the event's discipline.
 *
 * The single `User.competitionLevel` column is deprecated (#239): read only
 * as a fallback for profiles without any per-discipline level, served to
 * older app versions as a value derived from the per-discipline levels, and
 * dropped in phase 2 (docs/exploitation/retrait-niveau-competition-unique.md).
 *
 * Ten Dance (10 danses): events are only "majeures", open to dancers who
 * practise BOTH Latin and Standard, with no level requirement (product owner
 * decision). So there is no "Ten Dance level": the helper returns null for it,
 * and eligibility checks {@link practisesDiscipline} instead.
 *
 * Levels are read from the `UserDiscipline` rows, with the legacy columns as a
 * fallback (#1024): {@link resolveDisciplineProfile}. Every rule below accepts
 * a profile with or without its rows.
 *
 * Pure module — no I/O.
 */
import type { PassportLevel } from "@prisma/client";
import {
  formatDiscipline,
  normalizeDiscipline,
  type Discipline,
} from "@ffd-connect/shared";
import { COMPETITION_LEVELS, type CompetitionLevel } from "../age-group";

/** Levels from the lowest to the highest. */
export const COMPETITION_LEVEL_ORDER: readonly CompetitionLevel[] = [
  "Débutant",
  "Intermédiaire",
  "Avancé",
  "International",
];

/** Fields of a user that carry discipline / level information. */
export interface CompetitionLevelProfile {
  competitionLevelLatin?: string | null;
  competitionLevelStandard?: string | null;
  /** @deprecated single legacy level, read only as a fallback. */
  competitionLevel?: string | null;
  /** Declared discipline (User.category): Latin, Standard or Ten Dance. */
  category?: string | null;
  /**
   * `UserDiscipline` rows of the dancer (`userDisciplineRowsSelect`): they win
   * over the columns above, see {@link resolveDisciplineProfile}.
   */
  disciplines?: readonly UserDisciplineRow[];
}

/** A `UserDiscipline` row as read by `userDisciplineRowsSelect`. */
export interface UserDisciplineRow {
  passportLevel: PassportLevel | null;
  competitionLevel: string | null;
  primary: boolean;
  discipline: { code: string };
}

/** Value of `User.category` a primary discipline of the sport dance stands for. */
const DECLARED_BY_CODE: Readonly<Record<string, Discipline>> = {
  LATIN: "Latin",
  STANDARD: "Standard",
  TEN_DANCE: "Ten Dance",
};

/**
 * Profile with its discipline fields read from the `UserDiscipline` rows
 * (ADR-0026 step 3, #1024), under the names of the legacy columns so that the
 * API keeps the same fields. The rows are dropped from the result.
 *
 * Fallback until #1029: a dancer without any sport dance row keeps the
 * columns, and so does a `category` no row declares as primary (free text).
 * Only the fields present in the record are replaced: a narrower select never
 * gains a field.
 */
export function resolveDisciplineProfile<T extends object>(
  record: T & Pick<CompetitionLevelProfile, "disciplines">,
): Omit<T, "disciplines"> {
  const { disciplines, ...columns } = record;
  const rows = (disciplines ?? []).filter(
    (row) => row.discipline.code in DECLARED_BY_CODE,
  );
  if (rows.length === 0) return columns;

  const latin = rows.find((row) => row.discipline.code === "LATIN");
  const standard = rows.find((row) => row.discipline.code === "STANDARD");
  const primary = rows.find((row) => row.primary);
  const stored: Record<string, string | null> = {
    competitionLevelLatin: latin?.competitionLevel ?? null,
    competitionLevelStandard: standard?.competitionLevel ?? null,
    passportLevelLatin: latin?.passportLevel ?? null,
    passportLevelStandard: standard?.passportLevel ?? null,
    ...(primary && { category: DECLARED_BY_CODE[primary.discipline.code] }),
  };
  return {
    ...columns,
    ...Object.fromEntries(
      Object.entries(stored).filter(([field]) => field in columns),
    ),
  };
}

/**
 * French label of a discipline for user-facing text ("Latines", "Standards",
 * "10 danses"). Stored values are unchanged; an unknown value is returned
 * trimmed as is.
 */
export function disciplineLabel(category: string | null | undefined): string {
  return formatDiscipline(category).trim();
}

/** Returns the value as a known competition level, or null. */
export function toCompetitionLevel(
  value: string | null | undefined,
): CompetitionLevel | null {
  const v = value?.trim();
  if (!v) return null;
  return (COMPETITION_LEVELS as readonly string[]).includes(v)
    ? (v as CompetitionLevel)
    : null;
}

/** Rank of a level (0 = Débutant); -1 when unknown. */
export function competitionLevelRank(value: string | null | undefined): number {
  const level = toCompetitionLevel(value);
  return level ? COMPETITION_LEVEL_ORDER.indexOf(level) : -1;
}

/**
 * True when the profile holds at least one valid per-discipline level. The
 * deprecated single `competitionLevel` is only a fallback for profiles where
 * this is false (rows never backfilled, or written by a pre-#210 revision):
 * once a discipline level exists, the legacy value is ignored, otherwise a
 * cleared discipline level would resurface a stale legacy one (#239).
 */
export function hasDisciplineLevel(
  profile: CompetitionLevelProfile | null | undefined,
): boolean {
  const user = profile && resolveDisciplineProfile(profile);
  return (
    toCompetitionLevel(user?.competitionLevelLatin) !== null ||
    toCompetitionLevel(user?.competitionLevelStandard) !== null
  );
}

/** Legacy single level, only when no per-discipline level is set. */
function legacyFallback(
  user: CompetitionLevelProfile,
): CompetitionLevel | null {
  return hasDisciplineLevel(user)
    ? null
    : toCompetitionLevel(user.competitionLevel);
}

/** Highest level the dancer holds in any discipline (legacy as fallback). */
export function getHighestCompetitionLevel(
  profile: CompetitionLevelProfile | null | undefined,
): CompetitionLevel | null {
  if (!profile) return null;
  const user = resolveDisciplineProfile(profile);
  let best: CompetitionLevel | null = null;
  for (const candidate of [
    user.competitionLevelLatin,
    user.competitionLevelStandard,
  ]) {
    const level = toCompetitionLevel(candidate);
    if (level && competitionLevelRank(level) > competitionLevelRank(best)) {
      best = level;
    }
  }
  return best ?? legacyFallback(user);
}

/**
 * Competition level of a dancer for an event discipline.
 * - Latin → `competitionLevelLatin`, Standard → `competitionLevelStandard`.
 *   The deprecated single `competitionLevel` is used only when the profile
 *   has no per-discipline level at all.
 * - Ten Dance → null: 10-dance events have no level requirement.
 * - Unknown discipline → the highest level (best effort).
 */
export function getCompetitionLevelForCategory(
  profile: CompetitionLevelProfile | null | undefined,
  category: string | null | undefined,
): CompetitionLevel | null {
  if (!profile) return null;
  const user = resolveDisciplineProfile(profile);
  switch (normalizeDiscipline(category)) {
    case "Latin":
      return (
        toCompetitionLevel(user.competitionLevelLatin) ?? legacyFallback(user)
      );
    case "Standard":
      return (
        toCompetitionLevel(user.competitionLevelStandard) ??
        legacyFallback(user)
      );
    case "Ten Dance":
      return null;
    default:
      return getHighestCompetitionLevel(user);
  }
}

/**
 * Value served as the deprecated `competitionLevel` API field (older app
 * versions only know it) and mirrored in the legacy column for a rolled-back
 * revision: the highest per-discipline level, the legacy value when the
 * profile has none. Removed with the column in phase 2 (#239).
 *
 * @alias of getHighestCompetitionLevel
 */
export const deriveLegacyCompetitionLevel = getHighestCompetitionLevel;

/**
 * Record to serve: discipline fields read from the `UserDiscipline` rows
 * ({@link resolveDisciplineProfile}, which drops the rows), and
 * `competitionLevel` replaced by the value derived from the per-discipline
 * levels ({@link deriveLegacyCompetitionLevel}) for older app versions.
 */
export function withDerivedCompetitionLevel<T extends CompetitionLevelProfile>(
  record: T,
): Omit<T, "disciplines"> & {
  competitionLevel: CompetitionLevel | null;
} {
  return {
    ...resolveDisciplineProfile(record),
    competitionLevel: deriveLegacyCompetitionLevel(record),
  };
}

/** Level fields a writer may send. `undefined` = absent, `null` = cleared. */
export interface CompetitionLevelWrite {
  competitionLevel?: string | null;
  competitionLevelLatin?: string | null;
  competitionLevelStandard?: string | null;
}

/**
 * Backward compatibility for writers that only know the deprecated single
 * `competitionLevel` (older back-office): when it is written WITHOUT any
 * per-discipline level in the same payload, it is copied to both disciplines
 * (otherwise the per-discipline values, read first, would hide the edit).
 * The legacy key itself is dropped: it is never written as such any more
 * (see {@link legacyCompetitionLevelMirror}).
 */
export function mirrorLegacyCompetitionLevel<T extends CompetitionLevelWrite>(
  fields: T,
): Omit<T, "competitionLevel"> {
  const { competitionLevel, ...rest } = fields;
  if (
    competitionLevel === undefined ||
    rest.competitionLevelLatin !== undefined ||
    rest.competitionLevelStandard !== undefined
  ) {
    return rest;
  }
  return {
    ...rest,
    competitionLevelLatin: competitionLevel,
    competitionLevelStandard: competitionLevel,
  };
}

/**
 * Rollback mirror of the legacy column (#239, phase 1): when a write touches
 * a per-discipline level, the legacy column receives the derived value, so a
 * rolled-back revision serves a fresh value and the read fallback can never
 * resurface a stale one. `undefined` when the write touches no level (column
 * left as is). `current` = the stored levels, for partial updates.
 */
export function legacyCompetitionLevelMirror(
  write: Omit<CompetitionLevelWrite, "competitionLevel">,
  current?: Omit<CompetitionLevelWrite, "competitionLevel"> | null,
): CompetitionLevel | null | undefined {
  if (
    write.competitionLevelLatin === undefined &&
    write.competitionLevelStandard === undefined
  ) {
    return undefined;
  }
  return getHighestCompetitionLevel({
    competitionLevelLatin:
      write.competitionLevelLatin !== undefined
        ? write.competitionLevelLatin
        : (current?.competitionLevelLatin ?? null),
    competitionLevelStandard:
      write.competitionLevelStandard !== undefined
        ? write.competitionLevelStandard
        : (current?.competitionLevelStandard ?? null),
  });
}

/**
 * Does the dancer practise this discipline?
 * Signals: a per-discipline level set, or the declared discipline
 * (User.category; "Ten Dance" means both Latin and Standard).
 * - Latin / Standard → that discipline is covered.
 * - Ten Dance → BOTH Latin and Standard are covered.
 * Returns null when the profile carries no discipline information at all
 * (callers then do not block on the discipline).
 */
export function practisesDiscipline(
  profile: CompetitionLevelProfile | null | undefined,
  category: string | null | undefined,
): boolean | null {
  if (!profile) return null;
  const user = resolveDisciplineProfile(profile);
  const declared = normalizeDiscipline(user.category);
  const hasLatinLevel = toCompetitionLevel(user.competitionLevelLatin) !== null;
  const hasStandardLevel =
    toCompetitionLevel(user.competitionLevelStandard) !== null;
  if (!declared && !hasLatinLevel && !hasStandardLevel) return null;

  const latin =
    hasLatinLevel || declared === "Latin" || declared === "Ten Dance";
  const standard =
    hasStandardLevel || declared === "Standard" || declared === "Ten Dance";

  switch (normalizeDiscipline(category)) {
    case "Latin":
      return latin;
    case "Standard":
      return standard;
    case "Ten Dance":
      return latin && standard;
    default:
      // Unknown event discipline: nothing to compare against.
      return null;
  }
}

/**
 * Discipline(s) the dancer actually practises, for display (licence card,
 * Apple Wallet pass — #552). "Ten Dance" only when BOTH Latin and Standard
 * are practised.
 *
 * Source of truth is the dancer's profile, not `License.category`: the latter
 * is written once (federation import, or a placeholder for beta licences) and
 * never follows the profile edits made in the back-office. Precedence:
 * 1. a declared single discipline (User.category = Latin / Standard): an
 *    explicit choice, never a placeholder;
 * 2. the per-discipline competition levels: one set → that discipline, both
 *    set → Ten Dance (a "Ten Dance" User.category may be a registration
 *    placeholder copied from the licence, so it must not hide a Latin-only or
 *    Standard-only level);
 * 3. a declared "Ten Dance";
 * 4. the licence's own category (`fallback`), when it is a known discipline.
 * Returns null when nothing is known.
 */
export function practisedDiscipline(
  profile: CompetitionLevelProfile | null | undefined,
  fallback?: string | null,
): Discipline | null {
  const user = profile && resolveDisciplineProfile(profile);
  const declared = normalizeDiscipline(user?.category);
  if (declared === "Latin" || declared === "Standard") return declared;

  const latin = toCompetitionLevel(user?.competitionLevelLatin) !== null;
  const standard = toCompetitionLevel(user?.competitionLevelStandard) !== null;
  if (latin && standard) return "Ten Dance";
  if (latin) return "Latin";
  if (standard) return "Standard";

  return declared ?? normalizeDiscipline(fallback);
}

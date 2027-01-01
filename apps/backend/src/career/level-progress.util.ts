import {
  isDanceFamily,
  normalizeDiscipline,
  type DanceFamily,
} from "@ffd-connect/shared";
import { CompetitionType, EventKind, EventType } from "@prisma/client";
import type { CompetitionLevel } from "../common/age-group/age-group.util";
import {
  getMaxLevelForCoupleAgeGroup,
  passportOrder,
  type PassportLevelValue,
} from "../common/level-accession/level-accession.util";
import { toCompetitionLevel } from "../common/competition-level";
import type {
  CareerLevelCondition,
  CareerLevelProgress,
  CareerLevelTrack,
} from "./career.types";
import { foldTitle, type SelectionCompetition } from "./selection-path.util";

/**
 * Accession au niveau supérieur, COUPLES (règlement technique FFDanse 2025,
 * article 3 et annexe 3 ; docs/regles-metier/niveaux-couples-accession.md).
 * Repères seulement : l'app ne change jamais un niveau, et elle ne connaît que
 * les résultats qui y sont enregistrés.
 */
export const LEVEL_RULES_YEAR = 2025;

export const POINTS_TO_INTERNATIONAL = 750;
const EVENTS_TO_ADVANCED = 10;

/** Annexe 3 : points de base de la place 1, 2, 3… puis par tranche. */
const BASE_POINTS: readonly number[] = [
  100, 95, 90, 85, 80, 75, 70, 65, 60, 55, 45, 35, 30, 25, 23, 22, 21, 20, 19,
  18, 17, 16, 15, 14,
];
const BASE_POINTS_BEYOND: readonly [lastPlace: number, points: number][] = [
  [28, 13],
  [36, 12],
  // Le tableau officiel cite 57 et 58 sur deux lignes : la plus basse.
  [56, 11],
  [112, 10],
  [Infinity, 8],
];

/** Annexe 3 : coefficient (en dixièmes) selon le nombre de couples. */
const COEFFICIENT_TENTHS: readonly [maxCouples: number, tenths: number][] = [
  [3, 7],
  [7, 8],
  [14, 10],
  [28, 12],
  [56, 13],
  [112, 14],
  [Infinity, 15],
];

/** Points d'une place, ou `null` si le classement ou l'effectif est incohérent. */
export function pointsForResult(place: number, couples: number): number | null {
  if (!Number.isInteger(place) || !Number.isInteger(couples)) return null;
  if (place < 1 || couples < place) return null;
  // Art. 3 §1 : un couple seul marque les points de la deuxième place.
  const counted = couples === 1 ? 2 : place;
  const base =
    BASE_POINTS[counted - 1] ??
    BASE_POINTS_BEYOND.find(([last]) => counted <= last)![1];
  const tenths = COEFFICIENT_TENTHS.find(([max]) => couples <= max)![1];
  return Math.round((base * tenths) / 10);
}

/** Une participation du danseur : résultat enregistré, ou check-in. */
export interface LevelEntry {
  eventId: string;
  category: string;
  ageGroup: string;
  level: string | null;
  eventType: EventType;
  eventKind: EventKind | null;
  competition: SelectionCompetition & {
    competitionType: CompetitionType | null;
  };
  /** Absent pour un simple check-in. */
  result: { ranking: number; totalParticipants: number | null } | null;
}

export interface LevelProfile {
  levels: Record<DanceFamily, string | null>;
  passports: Record<DanceFamily, string | null>;
}

/** Critérium national : sous-type saisi par l'organisateur, sinon le titre. */
export function isNationalCriterium(
  competition: Pick<SelectionCompetition, "title" | "majorSubType">,
): boolean {
  if (competition.majorSubType) {
    return competition.majorSubType === "CRITERIUMS_NATIONAUX";
  }
  return /\bcriteriums? nationa(l|ux)\b/.test(foldTitle(competition.title));
}

/** Un critérium compte comme classificatrice (art. 3 §2.2). */
const isQualifying = (entry: LevelEntry): boolean =>
  entry.eventKind === null ||
  entry.eventKind === EventKind.CLASSIFICATRICE ||
  (entry.eventKind === EventKind.MAJEURE &&
    isNationalCriterium(entry.competition));

const isAdultOrSenior = (ageGroup: string): boolean =>
  ageGroup === "Adulte" || ageGroup.startsWith("Senior");

const passport = (
  owned: string | null,
  required: PassportLevelValue,
): CareerLevelCondition => ({
  kind: "PASSPORT",
  required,
  current: passportOrder(owned) >= passportOrder(required) ? 1 : 0,
  target: 1,
});

/** Une épreuve par identifiant ; le résultat l'emporte sur le check-in. */
function distinctEvents(entries: readonly LevelEntry[]): LevelEntry[] {
  const byEvent = new Map<string, LevelEntry>();
  for (const entry of entries) {
    const known = byEvent.get(entry.eventId);
    const better =
      !known ||
      (entry.result !== null &&
        (known.result === null || entry.result.ranking < known.result.ranking));
    if (better) byEvent.set(entry.eventId, entry);
  }
  return [...byEvent.values()];
}

export function buildLevelProgress(input: {
  profile: LevelProfile;
  entries: readonly LevelEntry[];
  seasonStart: Date;
  /** Début du couple actuel : les points repartent alors de zéro. */
  coupleSince: Date | null;
}): CareerLevelProgress {
  const tracks: CareerLevelTrack[] = [];
  for (const discipline of ["Latin", "Standard"] as const) {
    const level = toCompetitionLevel(input.profile.levels[discipline]);
    if (!level) continue;
    const played = distinctEvents(
      input.entries.filter((entry) => {
        const family = normalizeDiscipline(entry.category);
        return (
          isDanceFamily(family) &&
          family === discipline &&
          entry.eventType === EventType.COUPLE &&
          entry.level === level &&
          isQualifying(entry)
        );
      }),
    ).sort((a, b) => +b.competition.date - +a.competition.date);
    // Sans épreuve enregistrée à ce niveau, l'app n'a rien à dire.
    if (played.length === 0) continue;
    const track = trackFor(discipline, level, played, input);
    if (track) tracks.push(track);
  }
  return { rulesYear: LEVEL_RULES_YEAR, tracks };
}

function trackFor(
  discipline: DanceFamily,
  level: CompetitionLevel,
  played: readonly LevelEntry[],
  input: Parameters<typeof buildLevelProgress>[0],
): CareerLevelTrack | null {
  const ageGroup = played[0].ageGroup;
  const thisSeason = played.filter(
    (entry) => entry.competition.date >= input.seasonStart,
  );
  const criterium = (entries: readonly LevelEntry[]): CareerLevelCondition => ({
    kind: "CRITERIUM",
    current: entries.some((e) => isNationalCriterium(e.competition)) ? 1 : 0,
    target: 1,
  });
  const owned = input.profile.passports[discipline];

  switch (level) {
    case "Débutant":
      return {
        discipline,
        ageGroup,
        level,
        nextLevel: "Intermédiaire",
        conditions: [
          {
            kind: "EVENTS",
            current: Math.min(thisSeason.length, 1),
            target: 1,
          },
          passport(owned, "VERT"),
        ],
        resultsWithoutPoints: 0,
        pointsSince: null,
      };
    case "Intermédiaire":
      // Art. 3 §3 : plafond de la classe d'âge (Juvénile, Junior I).
      if (getMaxLevelForCoupleAgeGroup(ageGroup) === "Intermédiaire") {
        return null;
      }
      return {
        discipline,
        ageGroup,
        level,
        nextLevel: "Avancé",
        conditions: [
          {
            kind: "EVENTS",
            current: played.length,
            target: EVENTS_TO_ADVANCED,
          },
          criterium(played),
          passport(owned, "VIOLET"),
        ],
        resultsWithoutPoints: 0,
        pointsSince: null,
      };
    case "Avancé": {
      if (!isAdultOrSenior(ageGroup)) return null;
      // Art. 3 §1 : compétitions nationales, classes adulte et seniors.
      const scoring = played.filter(
        (entry) =>
          entry.result !== null &&
          isAdultOrSenior(entry.ageGroup) &&
          entry.competition.competitionType !== CompetitionType.PROXIMITE &&
          (!input.coupleSince || entry.competition.date >= input.coupleSince),
      );
      const points = scoring.map(({ result }) =>
        result?.totalParticipants
          ? pointsForResult(result.ranking, result.totalParticipants)
          : null,
      );
      return {
        discipline,
        ageGroup,
        level,
        nextLevel: "International",
        conditions: [
          {
            kind: "POINTS",
            current: points.reduce<number>((sum, p) => sum + (p ?? 0), 0),
            target: POINTS_TO_INTERNATIONAL,
          },
          criterium(thisSeason),
          passport(owned, "ROUGE"),
        ],
        resultsWithoutPoints: points.filter((p) => p === null).length,
        pointsSince: input.coupleSince?.toISOString() ?? null,
      };
    }
    case "International":
      return null;
  }
}

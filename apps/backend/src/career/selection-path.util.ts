import {
  isDanceFamily,
  normalizeDiscipline,
  type DanceFamily,
} from "@ffd-connect/shared";
import { EventKind, EventType } from "@prisma/client";
import {
  COUPLE_AGE_GROUPS,
  ESPOIR_AGE_GROUP,
} from "../common/age-group/age-group.util";
import type {
  CareerSelection,
  CareerSelectionStep,
  CareerSelectionTrack,
} from "./career.types";

/**
 * Parcours de sélection au championnat de France Latines / Standards, COUPLES
 * (règlement sportif FFDanse 2025, articles 15 et 16). L'app n'en déduit
 * jamais une sélection : le nombre de couples retenus est fixé chaque année
 * par la direction technique nationale. Elle dit seulement ce qu'elle sait des
 * participations du danseur.
 */
export const SELECTION_RULES_YEAR = 2025;

/** Art. 16 : le classement Top Danse porte sur les trois dernières Coupes. */
export const SELECTION_CUPS_COUNT = 3;

/** Art. 15 §1.1 : le championnat régional suffit. */
const AUTOMATIC_AGE_GROUPS: readonly string[] = [
  "Juvénile I",
  "Juvénile II",
  "Junior I",
];

const SELECTION_AGE_GROUPS: readonly string[] = [
  ...COUPLE_AGE_GROUPS,
  ESPOIR_AGE_GROUP,
];

export interface SelectionCompetition {
  id: string;
  title: string;
  date: Date;
  majorSubType: string | null;
}

/** Une épreuve disputée (résultat, check-in) ou une inscription confirmée. */
export interface SelectionEntry {
  proof: "PLAYED" | "REGISTERED";
  event: {
    category: string;
    ageGroup: string;
    eventType: EventType;
    eventKind: EventKind | null;
  };
  competition: SelectionCompetition;
}

/** Titre sans casse ni accents, pour y reconnaître une compétition. */
export const foldTitle = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/**
 * Championnat régional ? Le sous-type saisi par l'organisateur fait foi ; le
 * calendrier fédéral n'en porte pas, on lit alors le titre.
 */
export function isRegionalChampionship(
  competition: Pick<SelectionCompetition, "title" | "majorSubType">,
): boolean {
  if (competition.majorSubType) {
    return competition.majorSubType === "CHAMPIONNAT_REGIONAL";
  }
  return /\bchampionnats? (inter-?)?regiona(l|ux)\b/.test(
    foldTitle(competition.title),
  );
}

interface TrackKey {
  discipline: DanceFamily;
  ageGroup: string;
}

/** Épreuve du parcours : couple, Latines ou Standards, une classe d'âge. */
function trackOf({ event }: SelectionEntry): TrackKey | null {
  const discipline = normalizeDiscipline(event.category);
  if (!isDanceFamily(discipline)) return null;
  if (event.eventType !== EventType.COUPLE) return null;
  // Un Open réunit des classes d'âge ou des niveaux : il ne dit pas dans
  // laquelle le couple est classé.
  if (event.eventKind === EventKind.OPEN) return null;
  if (!SELECTION_AGE_GROUPS.includes(event.ageGroup)) return null;
  // Art. 16 : pas de Top Danse en Latines pour les Senior V.
  if (event.ageGroup === "Senior V" && discipline === "Latin") return null;
  return { discipline, ageGroup: event.ageGroup };
}

const stepOf = (entries: readonly SelectionEntry[]): CareerSelectionStep => {
  if (entries.some((e) => e.proof === "PLAYED")) return "PLAYED";
  return entries.length > 0 ? "REGISTERED" : "NONE";
};

export function buildSelectionPath(input: {
  seasonLabel: string;
  seasonStart: Date;
  /** Les dernières Coupes de France déjà passées, au plus trois. */
  cups: readonly { id: string; title: string; date: Date }[];
  entries: readonly SelectionEntry[];
}): CareerSelection {
  const byTrack = new Map<string, { key: TrackKey; list: SelectionEntry[] }>();
  for (const entry of input.entries) {
    const key = trackOf(entry);
    if (!key) continue;
    const id = `${key.discipline}|${key.ageGroup}`;
    const track = byTrack.get(id) ?? { key, list: [] };
    track.list.push(entry);
    byTrack.set(id, track);
  }

  const tracks: CareerSelectionTrack[] = [];
  for (const { key, list } of byTrack.values()) {
    const thisSeason = list.filter(
      (e) => e.competition.date >= input.seasonStart,
    );
    // Une classe d'âge quittée la saison passée n'est plus un parcours.
    if (thisSeason.length === 0) continue;
    const automatic = AUTOMATIC_AGE_GROUPS.includes(key.ageGroup);
    tracks.push({
      discipline: key.discipline,
      ageGroup: key.ageGroup,
      regional: stepOf(
        thisSeason.filter((e) => isRegionalChampionship(e.competition)),
      ),
      cups: automatic
        ? null
        : {
            // Art. 16 : deux meilleurs résultats, un seul en Junior II.
            counted: key.ageGroup === "Junior II" ? 1 : 2,
            latest: input.cups.map((cup) => ({
              id: cup.id,
              title: cup.title,
              date: cup.date.toISOString(),
              step: stepOf(list.filter((e) => e.competition.id === cup.id)),
            })),
          },
    });
  }

  tracks.sort(
    (a, b) =>
      a.discipline.localeCompare(b.discipline) ||
      SELECTION_AGE_GROUPS.indexOf(a.ageGroup) -
        SELECTION_AGE_GROUPS.indexOf(b.ageGroup),
  );
  return {
    season: input.seasonLabel,
    rulesYear: SELECTION_RULES_YEAR,
    tracks,
  };
}

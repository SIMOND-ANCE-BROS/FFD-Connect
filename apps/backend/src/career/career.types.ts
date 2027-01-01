export interface CareerPartnership {
  id: string;
  status: string;
  startDate: string;
  endDate: string | null;
  partner: {
    id: string;
    firstName: string;
    lastName: string;
    clubName: string | null;
  };
  clubName: string;
  secondaryClubName: string | null;
  isCurrent: boolean;
}

export interface CareerRegistration {
  id: string;
  status: string;
  bibNumber: number | null;
  partnerName: string | null;
  event: {
    id: string;
    category: string;
    ageGroup: string;
    level: string | null;
  };
  competition: {
    id: string;
    title: string;
    date: string;
    location: string;
    status: string;
  };
}

export interface CareerResult {
  id: string;
  eventId: string;
  round: string;
  ranking: number;
  /** Nombre total de participants à l'épreuve (pour afficher "Xe sur Y"). */
  totalParticipants: number | null;
  participantLabel: string | null;
  event: { category: string; ageGroup: string };
  competition: { id: string; title: string; date: string };
}

export interface CareerResponse {
  partnerships: CareerPartnership[];
  registrations: CareerRegistration[];
  results: CareerResult[];
}

/**
 * Ce que l'app sait d'une étape : épreuve disputée (résultat ou check-in),
 * inscription confirmée, ou rien.
 */
export type CareerSelectionStep = "PLAYED" | "REGISTERED" | "NONE";

/** Parcours vers le championnat de France, par spécialité et classe d'âge. */
export interface CareerSelectionTrack {
  discipline: "Latin" | "Standard";
  ageGroup: string;
  regional: CareerSelectionStep;
  /** Null : le championnat régional suffit (Juvénile, Junior I). */
  cups: {
    /** Nombre de meilleurs résultats retenus par le classement Top Danse. */
    counted: number;
    /** Les dernières Coupes de France connues, la plus récente d'abord. */
    latest: {
      id: string;
      title: string;
      date: string;
      step: CareerSelectionStep;
    }[];
  } | null;
}

export interface CareerSelection {
  /** « 2026-2027 » */
  season: string;
  /** Année du règlement sportif dont viennent les règles. */
  rulesYear: number;
  tracks: CareerSelectionTrack[];
}

/** Une condition d'accession : remplie quand `current` atteint `target`. */
export interface CareerLevelCondition {
  kind: "EVENTS" | "CRITERIUM" | "POINTS" | "PASSPORT";
  current: number;
  target: number;
  /** Couleur demandée, pour `PASSPORT` (celui du danseur seulement). */
  required?: string;
}

/** Vers le niveau supérieur, dans une spécialité. */
export interface CareerLevelTrack {
  discipline: "Latin" | "Standard";
  ageGroup: string;
  level: string;
  nextLevel: string;
  conditions: CareerLevelCondition[];
  /** Résultats dont l'effectif manque : leurs points ne sont pas comptés. */
  resultsWithoutPoints: number;
  /** Début du couple dans l'app : points comptés depuis. Null hors Avancé. */
  pointsSince: string | null;
}

export interface CareerLevelProgress {
  /** Année du règlement technique dont viennent les règles. */
  rulesYear: number;
  tracks: CareerLevelTrack[];
}

/** Sa propre carrière : sélection et progression ne sont montrées qu'à soi. */
export interface OwnCareerResponse extends CareerResponse {
  selection: CareerSelection;
  levelProgress: CareerLevelProgress;
}

export interface CareerSearchMember {
  id: string;
  firstName: string;
  lastName: string;
  clubName: string | null;
}

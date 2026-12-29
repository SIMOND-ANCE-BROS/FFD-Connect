import type {
  PartnerSearchCardDto,
  PartnerSearchGoal,
  PartnerSearchLevelDto,
  PartnerSearchMeDto,
  PartnerSearchPhotoStatus,
  PartnerSearchReportReason,
  PartnerSearchRole,
  PartnerSearchStyle,
  SavePartnerSearchProfileDto,
} from "../../../services/api/partner-search-api";

export type PartnerSearchRegion = SavePartnerSearchProfileDto["region"];
export type PartnerSearchRefusal = NonNullable<PartnerSearchMeDto["refusal"]>;

/** Same list and same limits as the server (partner-search.constants.ts). */
export const REGIONS: readonly PartnerSearchRegion[] = [
  "Auvergne-Rhône-Alpes",
  "Bourgogne-Franche-Comté",
  "Bretagne",
  "Centre-Val de Loire",
  "Corse",
  "Grand Est",
  "Hauts-de-France",
  "Île-de-France",
  "Normandie",
  "Nouvelle-Aquitaine",
  "Occitanie",
  "Pays de la Loire",
  "Provence-Alpes-Côte d'Azur",
  "Guadeloupe",
  "Guyane",
  "La Réunion",
  "Martinique",
  "Mayotte",
];
export const MIN_HEIGHT_CM = 120;
export const MAX_HEIGHT_CM = 230;
export const ABOUT_MAX = 300;
export const MESSAGE_MAX = 1000;
export const COMMENT_MAX = 500;
export const MAX_PHOTOS = 3;

export const STYLE_LABELS: Record<PartnerSearchStyle, string> = {
  LATIN: "Latines",
  STANDARD: "Standards",
};
export const ROLE_LABELS: Record<PartnerSearchRole, string> = {
  LEADER: "Cavalier",
  FOLLOWER: "Cavalière",
  BOTH: "Les deux",
};
const SEEKING_LABELS: Record<PartnerSearchRole, string> = {
  LEADER: "Un cavalier",
  FOLLOWER: "Une cavalière",
  BOTH: "Un cavalier ou une cavalière",
};
export const GOAL_LABELS: Record<PartnerSearchGoal, string> = {
  COMPETITION: "Compétition",
  LEISURE: "Loisir",
};
export const PHOTO_STATUS_LABELS: Record<PartnerSearchPhotoStatus, string> = {
  PENDING: "En vérification",
  APPROVED: "Visible",
  REJECTED: "Refusée",
};
export const REPORT_REASONS: readonly {
  value: PartnerSearchReportReason;
  label: string;
}[] = [
  { value: "INAPPROPRIATE_PHOTO", label: "Photo déplacée" },
  { value: "INAPPROPRIATE_MESSAGE", label: "Message déplacé" },
  { value: "HARASSMENT", label: "Harcèlement" },
  { value: "FALSE_PROFILE", label: "Faux profil" },
  { value: "MINOR", label: "Personne mineure" },
  { value: "OTHER", label: "Autre motif" },
];

export const REFUSAL_COPY: Record<
  PartnerSearchRefusal,
  { title: string; text: string }
> = {
  NOT_LICENSEE: {
    title: "Réservé aux danseurs",
    text: "La recherche de partenaire est ouverte aux comptes de licenciés.",
  },
  NO_VALID_LICENCE: {
    title: "Licence nécessaire",
    text: "Il faut une licence FFD valide, rattachée à votre compte, pour chercher un partenaire.",
  },
  AGE_UNKNOWN: {
    title: "Date de naissance manquante",
    text: "La recherche est réservée aux adultes, et votre date de naissance n'est pas connue. Écrivez-nous depuis les Réglages pour la compléter.",
  },
  MINOR: {
    title: "Réservé aux adultes",
    text: "La recherche de partenaire est ouverte à partir de 18 ans. Votre club peut vous aider à trouver un partenaire.",
  },
  SUSPENDED: {
    title: "Accès suspendu",
    text: "Votre accès à la recherche de partenaire a été suspendu après un signalement. Pour contester cette décision, écrivez à contact@gabin-simond.fr.",
  },
};

export const formatHeight = (cm: number): string =>
  `${Math.floor(cm / 100)},${String(cm % 100).padStart(2, "0")} m`;

/** « Latines · Avancé », or the dance passport without a competition level. */
export function levelLabel(level: PartnerSearchLevelDto): string {
  const detail =
    level.competitionLevel ??
    (level.passportLevel && `passeport ${level.passportLevel.toLowerCase()}`);
  return [STYLE_LABELS[level.style], detail].filter(Boolean).join(" · ");
}

/** « Une cavalière, de 1,60 m à 1,72 m ». */
export function seekingLabel(
  card: Pick<
    PartnerSearchCardDto,
    "seekingRole" | "minHeightCm" | "maxHeightCm"
  >,
): string {
  const { minHeightCm: min, maxHeightCm: max } = card;
  let height = "";
  if (min !== null && max !== null) {
    height = `, de ${formatHeight(min)} à ${formatHeight(max)}`;
  } else if (min !== null) {
    height = `, à partir de ${formatHeight(min)}`;
  } else if (max !== null) {
    height = `, jusqu'à ${formatHeight(max)}`;
  }
  return SEEKING_LABELS[card.seekingRole] + height;
}

/** « Camille » out of « Camille M. ». */
export const firstNameOf = (displayName: string): string =>
  displayName.replace(/ \S\.$/, "");

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/** « 14:05 » today, « 3 janv. » before. */
export function shortDate(iso: string, now = new Date()): string {
  const date = new Date(iso);
  return sameDay(date, now)
    ? date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

/** Date and time of a message. */
export function messageDate(iso: string, now = new Date()): string {
  const time = new Date(iso).toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return sameDay(new Date(iso), now) ? time : `${shortDate(iso, now)}, ${time}`;
}

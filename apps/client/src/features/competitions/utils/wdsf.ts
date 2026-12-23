import type { WdsfCompetitionDto } from "../../../services/api/wdsf-events-api";

/** French names of the countries WDSF names in English; others stay as is. */
const COUNTRY_NAMES: Record<string, string> = {
  Albania: "Albanie",
  Algeria: "Algérie",
  Argentina: "Argentine",
  Armenia: "Arménie",
  Australia: "Australie",
  Austria: "Autriche",
  Azerbaijan: "Azerbaïdjan",
  Belarus: "Biélorussie",
  Belgium: "Belgique",
  "Bosnia and Herzegovina": "Bosnie-Herzégovine",
  Brazil: "Brésil",
  Bulgaria: "Bulgarie",
  China: "Chine",
  "China, People's Republic of": "Chine",
  Colombia: "Colombie",
  Croatia: "Croatie",
  Cyprus: "Chypre",
  "Czech Republic": "Tchéquie",
  Czechia: "Tchéquie",
  Denmark: "Danemark",
  Egypt: "Égypte",
  Estonia: "Estonie",
  Finland: "Finlande",
  Georgia: "Géorgie",
  Germany: "Allemagne",
  "Great Britain": "Grande-Bretagne",
  Greece: "Grèce",
  Hungary: "Hongrie",
  Iceland: "Islande",
  India: "Inde",
  Indonesia: "Indonésie",
  Ireland: "Irlande",
  "Ireland, Republic of": "Irlande",
  Israel: "Israël",
  Italy: "Italie",
  Japan: "Japon",
  Kyrgyzstan: "Kirghizistan",
  Latvia: "Lettonie",
  Lithuania: "Lituanie",
  Macedonia: "Macédoine du Nord",
  "North Macedonia": "Macédoine du Nord",
  Malaysia: "Malaisie",
  Malta: "Malte",
  Mexico: "Mexique",
  Moldova: "Moldavie",
  Mongolia: "Mongolie",
  Montenegro: "Monténégro",
  Morocco: "Maroc",
  Netherlands: "Pays-Bas",
  "New Zealand": "Nouvelle-Zélande",
  Norway: "Norvège",
  Peru: "Pérou",
  "Peoples Republic of China": "Chine",
  "People's Republic of China": "Chine",
  Poland: "Pologne",
  Romania: "Roumanie",
  Russia: "Russie",
  "San Marino": "Saint-Marin",
  Senegal: "Sénégal",
  Serbia: "Serbie",
  Singapore: "Singapour",
  Slovakia: "Slovaquie",
  Slovenia: "Slovénie",
  "South Africa": "Afrique du Sud",
  "South Korea": "Corée du Sud",
  "Republic of Korea": "Corée du Sud",
  Spain: "Espagne",
  Sweden: "Suède",
  Switzerland: "Suisse",
  Thailand: "Thaïlande",
  Tunisia: "Tunisie",
  Turkey: "Turquie",
  Türkiye: "Turquie",
  Ukraine: "Ukraine",
  "United Kingdom": "Royaume-Uni",
  "United States": "États-Unis",
  "United States of America": "États-Unis",
  Uzbekistan: "Ouzbékistan",
  Vietnam: "Viêt Nam",
};

/**
 * WDSF ends most names with « in <city> - <country> on <dd/mm/yyyy> », which
 * the screens already show.
 */
export function competitionTitle(name: string): string {
  return name.replace(/^(.+) in .+ on \d{1,2}\/\d{1,2}\/\d{4}$/, "$1");
}

export function countryLabel(country: string): string {
  return COUNTRY_NAMES[country] ?? country;
}

export function placeLabel(place: { city: string; country: string }): string {
  return [place.city, countryLabel(place.country)].filter(Boolean).join(", ");
}

/** WDSF dates are calendar days: read and shown in UTC, never shifted. */
export function formatWdsfDay(
  day: string,
  options: Intl.DateTimeFormatOptions = {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  },
): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("fr-FR", {
    ...options,
    timeZone: "UTC",
  });
}

/** "5 décembre 2026", "Du 4 au 6 décembre 2026", "Du 30 mars au 1 avril 2026". */
export function formatWdsfRange(start: string, end: string): string {
  const full = { day: "numeric", month: "long", year: "numeric" } as const;
  if (start === end) return formatWdsfDay(start, full);
  let from: Intl.DateTimeFormatOptions = full;
  if (start.slice(0, 7) === end.slice(0, 7)) from = { day: "numeric" };
  else if (start.slice(0, 4) === end.slice(0, 4)) {
    from = { day: "numeric", month: "long" };
  }
  return `Du ${formatWdsfDay(start, from)} au ${formatWdsfDay(end, full)}`;
}

const STATUS_LABELS: Record<WdsfCompetitionDto["status"], string> = {
  SCHEDULED: "À venir",
  LIVE: "En cours",
  PROVISIONAL_RESULTS: "Classement provisoire",
  RESULTS: "Classement disponible",
  CANCELLED: "Annulée",
  POSTPONED: "Reportée",
};

/** WDSF may leave a past competition in a status from before its start. */
export function wdsfStatusLabel(
  { status, date }: Pick<WdsfCompetitionDto, "status" | "date">,
  now: Date = new Date(),
): string {
  if (status === "SCHEDULED" && date < now.toISOString().slice(0, 10)) {
    return "Classement non publié";
  }
  return STATUS_LABELS[status];
}

export function hasWdsfResults(status: WdsfCompetitionDto["status"]): boolean {
  return status === "RESULTS" || status === "PROVISIONAL_RESULTS";
}

const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

/** Case- and accent-insensitive search in any of the texts. */
export function matchesSearch(search: string, ...texts: string[]): boolean {
  const query = fold(search);
  return !query || texts.some((text) => fold(text).includes(query));
}

/** "12 épreuves", "1 épreuve". */
export function competitionCountLabel(count: number): string {
  return `${count} épreuve${count > 1 ? "s" : ""}`;
}

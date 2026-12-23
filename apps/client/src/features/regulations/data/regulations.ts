import latinStandard2025 from "./latinStandard2025.json";

export type RegulationTopic =
  | "AGES"
  | "DANCES"
  | "EVENTS"
  | "CHAMPIONSHIPS"
  | "OFFICIALS";

export interface RegulationArticle {
  id: string;
  /** « Article 5 », as printed: what a dancer quotes to an official. */
  reference: string;
  title: string;
  topic: RegulationTopic;
  paragraphs: string[];
}

export const REGULATION_TOPICS: { value: RegulationTopic; label: string }[] = [
  { value: "AGES", label: "Âges et niveaux" },
  { value: "DANCES", label: "Danses, figures et tenues" },
  { value: "EVENTS", label: "Épreuves" },
  { value: "CHAMPIONSHIPS", label: "Championnats" },
  { value: "OFFICIALS", label: "Jury et organisation" },
];

/**
 * The federation's sports rulebook for Latin and Standard dances, article by
 * article (#7). Text of `docs/references/ffd-reglement-2025/`, whose tables
 * were lost when it was scanned: the passage says so. Shipped with the app on
 * purpose: read at the venue, without a network, and it changes once a year.
 * To update it: `docs/exploitation/reglements-dans-l-app.md`.
 */
export const REGULATION = {
  name: "Règlement sportif Danses Latines et Standards",
  version: "applicable au 1er septembre 2025",
  articles: latinStandard2025 as RegulationArticle[],
};

import latinStandard2025 from "./latinStandard2025.json";
import technical2025 from "./technical2025.json";

export type RegulationTopic =
  | "AGES"
  | "DANCES"
  | "PASSPORT"
  | "EVENTS"
  | "CHAMPIONSHIPS"
  | "OFFICIALS";

export type Rulebook = "SPORTS" | "TECHNICAL";

export const RULEBOOK_NAMES: Record<Rulebook, string> = {
  SPORTS: "Règlement sportif",
  TECHNICAL: "Règlement technique",
};

export interface RegulationArticle {
  id: string;
  rulebook: Rulebook;
  /** Page of the official PDF where the article starts, when it is known. */
  page?: number;
  /** « Article 5 », as printed: what a dancer quotes to an official. */
  reference: string;
  title: string;
  topic: RegulationTopic;
  paragraphs: string[];
}

export const REGULATION_TOPICS: { value: RegulationTopic; label: string }[] = [
  { value: "AGES", label: "Âges et niveaux" },
  { value: "DANCES", label: "Danses, figures et tenues" },
  { value: "PASSPORT", label: "Passeport Danse" },
  { value: "EVENTS", label: "Épreuves" },
  { value: "CHAMPIONSHIPS", label: "Championnats" },
  { value: "OFFICIALS", label: "Jury et organisation" },
];

type ArticleText = Omit<RegulationArticle, "rulebook">;

/**
 * The federation's rulebooks for Latin and Standard dances, article by article
 * (#7, #1562). Shipped with the app on purpose: read at the venue, without a
 * network, and they change once a year. What was left out of each, and how to
 * update them: `docs/exploitation/reglements-dans-l-app.md`.
 */
export const REGULATION = {
  name: "Règlements sportif et technique Danses Latines et Standards",
  version: "applicables au 1er septembre 2025",
  articles: [
    ...(latinStandard2025 as ArticleText[]).map(
      (article): RegulationArticle => ({ ...article, rulebook: "SPORTS" }),
    ),
    ...(technical2025 as ArticleText[]).map(
      (article): RegulationArticle => ({ ...article, rulebook: "TECHNICAL" }),
    ),
  ],
};

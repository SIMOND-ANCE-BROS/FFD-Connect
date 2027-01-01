import type { RegulationArticle, RegulationTopic } from "../data/regulations";

export interface RegulationMatch {
  article: RegulationArticle;
  /** Paragraphs that contain a searched word; empty without a search. */
  excerpts: string[];
}

export interface TextPart {
  text: string;
  highlighted: boolean;
}

const IGNORED = new Set(["les", "des", "une", "pour", "par", "sur", "aux"]);
const CLASS_NUMBER = /^(i{1,3}|iv|v)$/;

/** Lower case without accents, one character for one: positions still match. */
const fold = (text: string): string =>
  Array.from(text, (char) => {
    const base = char.normalize("NFD").charAt(0).toLowerCase();
    return base.length === char.length ? base : char;
  }).join("");

/**
 * One pattern per searched word: start of a word, singular or plural. A class
 * number stays with its word, whole: « junior I » is not « junior II ».
 */
function patternsOf(query: string): string[] {
  const words = fold(query)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const patterns: string[] = [];
  words.forEach((word, index) => {
    const previous = words[index - 1];
    if (CLASS_NUMBER.test(word) && previous && patterns.length > 0) {
      patterns[patterns.length - 1] =
        `\\b${previous.replace(/s$/, "")}s?\\s+${word}\\b`;
      return;
    }
    if (IGNORED.has(word) || (word.length < 3 && !/^\d+$/.test(word))) return;
    const stem = word.length > 3 ? word.replace(/[sx]$/, "") : word;
    patterns.push(`\\b${stem}[a-z0-9]*`);
  });
  return patterns;
}

/**
 * Articles of a topic that contain every searched word: first those whose title
 * says it all (« Tenues Junior I »), then the others, each in rulebook order.
 */
export function searchRegulations(
  articles: readonly RegulationArticle[],
  query: string,
  topic: RegulationTopic | null,
): RegulationMatch[] {
  const patterns = patternsOf(query).map((source) => new RegExp(source));
  const inTitle = ({ title }: RegulationArticle) =>
    patterns.every((pattern) => pattern.test(fold(title)));
  return articles
    .filter((article) => topic === null || article.topic === topic)
    .filter((article) => {
      const text = fold([article.title, ...article.paragraphs].join("\n"));
      return patterns.every((pattern) => pattern.test(text));
    })
    .sort((a, b) => Number(inTitle(b)) - Number(inTitle(a)))
    .map((article) => ({
      article,
      excerpts: article.paragraphs.filter((paragraph) => {
        const text = fold(paragraph);
        return patterns.some((pattern) => pattern.test(text));
      }),
    }));
}

/** Cuts a text around the searched words, to highlight them. */
export function highlightParts(text: string, query: string): TextPart[] {
  const patterns = patternsOf(query);
  if (patterns.length === 0) return [{ text, highlighted: false }];
  const parts: TextPart[] = [];
  let end = 0;
  for (const match of fold(text).matchAll(
    new RegExp(patterns.join("|"), "g"),
  )) {
    if (match.index > end) {
      parts.push({ text: text.slice(end, match.index), highlighted: false });
    }
    end = match.index + match[0].length;
    parts.push({ text: text.slice(match.index, end), highlighted: true });
  }
  if (end < text.length) {
    parts.push({ text: text.slice(end), highlighted: false });
  }
  return parts;
}

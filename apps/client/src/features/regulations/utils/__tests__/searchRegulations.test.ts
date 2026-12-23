import { REGULATION, REGULATION_TOPICS } from "../../data/regulations";
import { highlightParts, searchRegulations } from "../searchRegulations";

const ids = (query: string, topic: Parameters<typeof searchRegulations>[2]) =>
  searchRegulations(REGULATION.articles, query, topic).map((m) => m.article.id);

const highlighted = (text: string, query: string) =>
  highlightParts(text, query)
    .filter((part) => part.highlighted)
    .map((part) => part.text);

describe("searchRegulations", () => {
  it("returns every article, without excerpts, when nothing is searched", () => {
    const all = searchRegulations(REGULATION.articles, "  ", null);
    expect(all).toHaveLength(REGULATION.articles.length);
    expect(all.every((match) => match.excerpts.length === 0)).toBe(true);
  });

  it("keeps the articles of the chosen topic", () => {
    expect(ids("", "OFFICIALS")).toEqual([
      "10",
      "corps-arbitral",
      "17",
      "18",
      "19",
      "20",
    ]);
  });

  it("ignores accents, case and plural", () => {
    expect(ids("RECLAMATIONS", null)).toEqual(ids("réclamation", null));
    expect(ids("réclamation", null)).toContain("13");
  });

  it("requires every word", () => {
    const both = ids("scrutateur piste", null);
    expect(both).toContain("18");
    expect(both).not.toContain("10");
  });

  it("gives the age rule of the class asked for, not of the next one", () => {
    const [ages] = searchRegulations(REGULATION.articles, "junior i", "AGES");
    expect(ages.article.id).toBe("5");
    expect(ages.excerpts).toContain(
      "• Junior I : 12 et 13 ans pour le plus âgé des deux partenaires",
    );
    expect(ages.excerpts.some((text) => text.startsWith("• Junior II "))).toBe(
      false,
    );
  });

  it("returns nothing for an unknown word", () => {
    expect(ids("trampoline", null)).toEqual([]);
  });

  it("treats punctuation as text, not as a pattern", () => {
    expect(ids("(.*", null)).toHaveLength(REGULATION.articles.length);
  });
});

describe("highlightParts", () => {
  it("keeps the original text, accents included", () => {
    const text = "La règle d’âge, et les âges.";
    expect(
      highlightParts(text, "age")
        .map((part) => part.text)
        .join(""),
    ).toBe(text);
    expect(highlighted(text, "age")).toEqual(["âge", "âges"]);
  });

  it("highlights the class with its number", () => {
    expect(highlighted("Junior I puis Junior II", "junior i")).toEqual([
      "Junior I",
    ]);
  });
});

describe("rulebook data", () => {
  it("has unique ids, a known topic and text in every article", () => {
    const topics = REGULATION_TOPICS.map(({ value }) => value);
    expect(new Set(REGULATION.articles.map(({ id }) => id)).size).toBe(
      REGULATION.articles.length,
    );
    for (const article of REGULATION.articles) {
      expect(topics).toContain(article.topic);
      expect(article.paragraphs.length).toBeGreaterThan(0);
      expect(article.paragraphs.every((text) => text.trim() !== "")).toBe(true);
    }
  });
});

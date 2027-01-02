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
      "technique-annexe-2-arbitres",
    ]);
  });

  it("searches both rulebooks (#1562)", () => {
    expect(ids("jury", null)).toEqual(
      expect.arrayContaining(["20", "technique-4-2-3"]),
    );
  });

  it.each([
    ["tenue junior i", "technique-annexe-2-2"],
    ["maquillage juvénile", "technique-annexe-2-1"],
    ["porté", "technique-2"],
    ["figures débutant", "technique-annexe-1"],
    ["tango bleu", "technique-passeport-bleu-tango"],
  ])("finds « %s » in the technical rulebook (#1562)", (query, id) => {
    expect(ids(query, null)).toContain(id);
  });

  it("puts the articles whose title answers first (#1562)", () => {
    expect(ids("tenue junior i", null)[0]).toBe("technique-annexe-2-2");
    expect(ids("tango bleu", null)[0]).toBe("technique-passeport-bleu-tango");
  });

  it("gives the points of a place, whatever the number of couples (#1562)", () => {
    const [points] = searchRegulations(
      REGULATION.articles,
      "points 1re place",
      null,
    ).filter(({ article }) => article.id === "technique-annexe-3");
    expect(points.excerpts.join("\n")).toContain("100 points (8 à 14 couples)");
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
      if (article.rulebook === "TECHNICAL") {
        expect(article.page).toBeGreaterThan(0);
      }
      expect(article.paragraphs.length).toBeGreaterThan(0);
      expect(article.paragraphs.every((text) => text.trim() !== "")).toBe(true);
    }
  });
});

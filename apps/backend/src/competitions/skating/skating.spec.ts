import {
  assertFinalMarks,
  computeFinal,
  type DanceMarks,
  InvalidMarksError,
  rankFinalSummary,
} from "./final";
import { type Placing, rankByMajority } from "./majority";
import { countRecalls } from "./recall";
import {
  DANCE_TABLES,
  FINAL_TABLES,
  RULE_10_TIES,
  SUMMARY_TABLES,
} from "./reference-tables";

const digits = (marks: string) => [...marks].map(Number);
const marksOf = (rows: Record<number, string>) =>
  new Map(Object.entries(rows).map(([c, m]) => [Number(c), digits(m)]));
const placesOf = (placings: Placing[]) =>
  new Map(placings.map((p) => [p.couple, p.place]));
const find = (placings: Placing[], couple: number) => {
  const placing = placings.find((p) => p.couple === couple);
  if (!placing) throw new Error(`No couple ${couple}`);
  return placing;
};

describe("Skating System (#650)", () => {
  describe("one dance (rules 5 to 8)", () => {
    it.each(DANCE_TABLES)("$name", ({ rows }) => {
      const marks = new Map(rows.map(([c, m]) => [c, digits(m)]));
      expect(() => assertFinalMarks([{ dance: "x", marks }])).not.toThrow();
      expect(placesOf(rankByMajority(marks))).toEqual(
        new Map(rows.map(([c, , place]) => [c, place])),
      );
    });

    it("tells which rule placed a couple, and why", () => {
      const table = (n: number) =>
        rankByMajority(
          new Map(DANCE_TABLES[n - 1].rows.map(([c, m]) => [c, digits(m)])),
        );
      expect(find(table(1), 1)).toMatchObject({
        rules: [5],
        explanation: "1re place : 3 fois (majorité : 3)",
      });
      expect(find(table(2), 2)).toMatchObject({
        rules: [5, 6],
        explanation: "2 et mieux : 4 fois (majorité : 3)",
      });
      expect(find(table(3), 3)).toMatchObject({
        rules: [5, 7],
        explanation: "2 et mieux : 3 fois, somme 6 (majorité : 3)",
      });
      expect(find(table(4), 2).explanation).toBe(
        "2 et mieux : 3 fois, somme 5, à égalité ; " +
          "3 et mieux : 3 fois, somme 5, à égalité ; " +
          "4 et mieux : 3 fois, somme 5, à égalité ; " +
          "5 et mieux : 5 fois (majorité : 3)",
      );
      expect(find(table(4), 2).rules).toEqual([5, 6, 7]);
      expect(find(table(5), 1).rules).toEqual([8]);
      expect(find(table(5), 4).rules).toEqual([7, 8]);
    });

    it("shares a place when nothing separates two couples (rule 7b)", () => {
      // Table 4 with the variant of its comment: couple 3 gets a 5, not a 6.
      const placings = rankByMajority(
        marksOf({
          1: "21511",
          2: "12255",
          3: "55122",
          4: "33336",
          5: "44464",
          6: "66643",
        }),
      );
      expect(find(placings, 2)).toMatchObject({
        place: 2,
        tiedWith: [3],
        rules: [5, 7],
      });
      expect(find(placings, 3)).toMatchObject({ place: 2, tiedWith: [2] });
      expect(find(placings, 4)).toMatchObject({ place: 4, tiedWith: [] });
    });
  });

  it("ranks nobody when there is nobody", () => {
    expect(rankByMajority(new Map())).toEqual([]);
    expect(rankFinalSummary(new Map(), new Map())).toEqual([]);
  });

  it("leaves a tie when rule 11 has no marks to read", () => {
    const summary = new Map([
      [1, [1, 2]],
      [2, [2, 1]],
    ]);
    const placings = rankFinalSummary(summary, new Map());
    expect(placings.map((p) => p.place)).toEqual([1, 1]);
  });

  describe("final summary (rules 9 and 10)", () => {
    // Identical marks: a wrong recourse to rule 11 would show as a tie.
    const noHelp = (couples: number[]) =>
      new Map(couples.map((c) => [c, [1, 1, 1]]));

    it.each(SUMMARY_TABLES)("$name", ({ rows }) => {
      const placings = rankFinalSummary(
        new Map(rows.map(([c, dances]) => [c, dances])),
        noHelp(rows.map(([c]) => c)),
      );
      expect(placesOf(placings)).toEqual(
        new Map(rows.map(([c, , place]) => [c, place])),
      );
      expect(placings.every((p) => p.tiedWith.length === 0)).toBe(true);
    });

    it("tells which rules settled a place", () => {
      const { rows } = SUMMARY_TABLES[1]; // OFFICIAL table 7
      const placings = rankFinalSummary(
        new Map(rows.map(([c, dances]) => [c, dances])),
        noHelp(rows.map(([c]) => c)),
      );
      expect(find(placings, 1)).toMatchObject({
        rules: [9, 10],
        explanation:
          "Total 9 ; pour la place 1, 2 danses « 1re place », somme 2",
      });
      expect(find(placings, 2).explanation).toBe(
        "Total 9 ; devancé à la place 1",
      );
      const byTotal = rankFinalSummary(new Map([[1, [1]]]), noHelp([1]));
      expect(byTotal[0].rules).toEqual([9]);
    });

    it.each(RULE_10_TIES)("$name: left to rule 11", ({ rows, ties }) => {
      const placings = rankFinalSummary(
        new Map(rows),
        noHelp(rows.map(([c]) => c)),
      );
      const shared = placings.filter((p) => p.rules.includes(11));
      expect(shared.map((p) => [p.place, p.couple])).toEqual(
        ties.flatMap((t) => t.couples.map((c) => [t.place, c])),
      );
      expect(shared.every((p) => p.tiedWith.length === 1)).toBe(true);
    });

    it("counts a place of 2.5 as a 3rd place, and adds it as 2.5", () => {
      const placings = rankFinalSummary(
        new Map([
          [1, [1, 1, 1]],
          [2, [2.5, 2, 4]],
          [3, [2.5, 4, 2]],
          [4, [4, 2.5, 2]],
        ]),
        noHelp([1, 2, 3, 4]),
      );
      // Equal on "2 and better" (one place each): 2.5 must not count there.
      expect(placings.filter((p) => p.place === 2)).toHaveLength(3);
    });
  });

  describe("whole finals (rules 2 to 11)", () => {
    it.each(FINAL_TABLES)("$name", ({ dances, rows }) => {
      const result = computeFinal(
        dances.map((dance, i) => ({
          dance,
          marks: new Map(rows.map(([c, marks]) => [c, digits(marks[i])])),
        })),
      );
      result.dances.forEach(({ placings }, i) => {
        expect(placesOf(placings)).toEqual(
          new Map(rows.map(([c, , places]) => [c, places[i]])),
        );
      });
      expect(placesOf(result.placings)).toEqual(
        new Map(rows.map(([c, , , place]) => [c, place])),
      );
    });

    it("gives the result of its only dance", () => {
      const marks = marksOf({ 7: "112", 8: "221" });
      const { placings, dances } = computeFinal([{ dance: "Jive", marks }]);
      expect(placings).toEqual(dances[0].placings);
      expect(find(placings, 7).rules).toEqual([5]);
    });

    it("shares the final place when rule 11 cannot decide either", () => {
      const result = computeFinal([
        { dance: "Samba", marks: marksOf({ 1: "112", 2: "221", 3: "333" }) },
        { dance: "Rumba", marks: marksOf({ 1: "221", 2: "112", 3: "333" }) },
      ]);
      expect(result.placings).toEqual([
        expect.objectContaining({ couple: 1, place: 1, tiedWith: [2] }),
        expect.objectContaining({ couple: 2, place: 1, tiedWith: [1] }),
        expect.objectContaining({ couple: 3, place: 3, tiedWith: [] }),
      ]);
      expect(find(result.placings, 1).rules).toEqual([9, 10, 11]);
      expect(find(result.placings, 1).explanation).toContain(
        "Total 3 ; pour la place 1, 1 danse « 1re place », somme 1, à égalité ; notes de toutes les danses",
      );
    });

    it("carries a shared place of a dance as its mean", () => {
      // Couples 2 and 3 share places 2 and 3 of the first dance (2.5 each).
      const { placings } = computeFinal([
        { dance: "Samba", marks: marksOf({ 1: "11", 2: "23", 3: "32" }) },
        { dance: "Rumba", marks: marksOf({ 1: "11", 2: "33", 3: "22" }) },
      ]);
      expect(find(placings, 3).explanation).toBe("Total 4.5");
      expect(find(placings, 2).explanation).toBe("Total 5.5");
    });
  });

  describe("marks that break the rules (2 to 4)", () => {
    const refuse = (dances: DanceMarks[], message: RegExp) => {
      expect(() => computeFinal(dances)).toThrow(InvalidMarksError);
      expect(() => computeFinal(dances)).toThrow(message);
    };
    const good = { dance: "Samba", marks: marksOf({ 1: "11", 2: "22" }) };

    it("refuses an empty final", () => {
      refuse([], /Aucune note/);
      refuse([{ dance: "Samba", marks: new Map() }], /Aucune note/);
      refuse([{ dance: "Samba", marks: new Map([[1, []]]) }], /Aucun juge/);
    });

    it("refuses a judge who ties couples or skips a place", () => {
      refuse(
        [{ dance: "Samba", marks: marksOf({ 1: "11", 2: "21" }) }],
        /Samba, juge 2/,
      );
      refuse(
        [{ dance: "Samba", marks: marksOf({ 1: "11", 2: "32" }) }],
        /Samba, juge 1/,
      );
    });

    it("refuses a missing couple, another couple or a missing judge", () => {
      const message = /Rumba : chaque juge/;
      refuse([good, { dance: "Rumba", marks: marksOf({ 1: "11" }) }], message);
      refuse(
        [good, { dance: "Rumba", marks: marksOf({ 1: "11", 3: "22" }) }],
        message,
      );
      refuse(
        [
          good,
          { dance: "Rumba", marks: marksOf({ 1: "11", 2: "22", 3: "33" }) },
        ],
        message,
      );
      refuse(
        [good, { dance: "Rumba", marks: marksOf({ 1: "1", 2: "2" }) }],
        message,
      );
    });
  });

  describe("recall to the next round (rule 1)", () => {
    const sheet = (judge: string, ...couples: number[]) => ({
      judge,
      dance: "Samba",
      couples,
    });

    it("recalls the couples with the most votes", () => {
      expect(
        countRecalls(
          [1, 2, 3, 4],
          [sheet("A", 1, 2), sheet("B", 2, 3), sheet("C", 2, 3)],
          2,
        ),
      ).toEqual({
        totals: [
          { couple: 2, recalls: 3 },
          { couple: 3, recalls: 2 },
          { couple: 1, recalls: 1 },
          { couple: 4, recalls: 0 },
        ],
        recalled: [2, 3],
        choices: null,
      });
    });

    it("recalls everyone when there are fewer couples than places", () => {
      expect(countRecalls([1, 2], [], 6).recalled).toEqual([1, 2]);
    });

    it("leaves a tie on the cut to the chairman", () => {
      const result = countRecalls(
        [1, 2, 3, 4],
        [sheet("A", 1, 2), sheet("B", 1, 3)],
        2,
      );
      expect(result.recalled).toBeNull();
      expect(result.choices).toEqual({ fewer: [1], more: [1, 2, 3] });
    });

    it("refuses a sheet with the wrong number of couples, or an absent one", () => {
      const count = (s: ReturnType<typeof sheet>) =>
        countRecalls([1, 2, 3], [s], 2);
      expect(() => count(sheet("A", 1))).toThrow(/1 couples rappelés/);
      expect(() => count(sheet("A", 1, 2, 3))).toThrow(InvalidMarksError);
      expect(() => count(sheet("A", 1, 1))).toThrow(InvalidMarksError);
      expect(() => count(sheet("A", 1, 9))).toThrow(/couple 9 ne participe/);
    });
  });
});

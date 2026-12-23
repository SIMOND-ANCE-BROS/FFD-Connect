import {
  byCountThenSum,
  column,
  groupEqual,
  type Marks,
  type Placing,
  rankByMajority,
  rowOf,
  tally,
} from "./majority";

export interface DanceMarks {
  dance: string;
  marks: Marks;
}

export interface DanceResult {
  dance: string;
  placings: Placing[];
}

export interface FinalResult {
  dances: DanceResult[];
  /** Places of the final, best first. */
  placings: Placing[];
}

/** Places in each dance (2.5 for a tie on places 2 and 3), by couple. */
export type FinalSummary = ReadonlyMap<number, readonly number[]>;

/** The marks break rules 1 to 4: no result may be computed from them. */
export class InvalidMarksError extends Error {}

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

/**
 * Rules 2 to 4: every judge places every couple of the final in every dance,
 * from 1 to the number of couples, without ties.
 */
export function assertFinalMarks(dances: readonly DanceMarks[]): void {
  const first = dances[0];
  if (!first || first.marks.size === 0) {
    throw new InvalidMarksError("Aucune note à calculer");
  }
  const couples = [...first.marks.keys()];
  const judges = [...first.marks.values()][0].length;
  if (judges === 0) throw new InvalidMarksError("Aucun juge");

  for (const { dance, marks } of dances) {
    if (
      marks.size !== couples.length ||
      couples.some((c) => marks.get(c)?.length !== judges)
    ) {
      throw new InvalidMarksError(
        `${dance} : chaque juge doit noter les mêmes couples dans chaque danse`,
      );
    }
    for (let judge = 0; judge < judges; judge++) {
      const given = new Set([...marks.values()].map((m) => m[judge]));
      const complete = couples.every((_, i) => given.has(i + 1));
      if (!complete) {
        throw new InvalidMarksError(
          `${dance}, juge ${judge + 1} : les places 1 à ${couples.length} doivent être données une fois chacune`,
        );
      }
    }
  }
}

/** Place used in the final summary: the mean of the places shared (rule 7). */
const summaryPlace = ({ place, tiedWith }: Placing) =>
  place + tiedWith.length / 2;

/** All the marks of a couple, every dance together (rule 11). */
function marksOfAllDances(dances: readonly DanceMarks[]): Marks {
  const all = new Map<number, number[]>();
  for (const { marks } of dances) {
    for (const [couple, given] of marks) {
      all.set(couple, [...rowOf(all, couple), ...given]);
    }
  }
  return all;
}

/**
 * Rules 9 to 11: final places from the places of each dance. `marks` are the
 * marks of all the dances together, read by rule 11 only.
 */
export function rankFinalSummary(
  summary: FinalSummary,
  marks: Marks,
): Placing[] {
  const totals = [...summary]
    .map(([couple, places]) => ({
      couple,
      total: places.reduce((sum, p) => sum + p, 0),
    }))
    .sort((a, b) => a.total - b.total);
  const placings: Placing[] = [];

  /** Rule 10, then 11: couples equal on points, from the next free place. */
  const breakTie = (
    couples: readonly number[],
    history: string,
    usedRules: readonly number[],
  ): void => {
    const place = placings.length + 1;
    if (couples.length === 1) {
      placings.push({
        couple: couples[0],
        place,
        tiedWith: [],
        rules: [...usedRules],
        explanation: history,
      });
      return;
    }

    const tallies = couples
      .map((c) => tally(c, rowOf(summary, c), place))
      .sort(byCountThenSum);
    const [best] = groupEqual(tallies, byCountThenSum);
    const winners = best.map((t) => t.couple);
    const others = couples.filter((c) => !winners.includes(c));
    const rules10 = [...new Set([...usedRules, 10])];
    const { count, sum } = best[0];
    const seen = `pour la place ${place}, ${plural(count, "danse")} « ${column(place)} », somme ${sum}`;
    const lost = `${history} ; devancé à la place ${place}`;

    if (winners.length === 1) {
      placings.push({
        couple: winners[0],
        place,
        tiedWith: [],
        rules: rules10,
        explanation: `${history} ; ${seen}`,
      });
    } else {
      applyRule11(winners, `${history} ; ${seen}, à égalité`, rules10);
    }
    // The others compete for the next free place, from rule 10 again.
    if (others.length > 0) breakTie(others, lost, rules10);
  };

  /** Only the best couple is placed; the others go back to rule 10 (11d). */
  const applyRule11 = (
    couples: readonly number[],
    history: string,
    usedRules: readonly number[],
  ): void => {
    const place = placings.length + 1;
    const [best] = rankByMajority(
      new Map(couples.map((c) => [c, rowOf(marks, c)])),
      place,
    );
    const winners = [best.couple, ...best.tiedWith];
    const rules = [...new Set([...usedRules, 11])];
    for (const couple of winners) {
      placings.push({
        couple,
        place,
        tiedWith: winners.filter((c) => c !== couple),
        rules,
        explanation: `${history} ; notes de toutes les danses, ${best.explanation}`,
      });
    }
    const others = couples.filter((c) => !winners.includes(c));
    if (others.length > 0) {
      breakTie(others, `${history} ; devancé à la place ${place}`, rules);
    }
  };

  for (const group of groupEqual(totals, (a, b) => a.total - b.total)) {
    breakTie(
      group.map((t) => t.couple),
      `Total ${group[0].total}`,
      [9],
    );
  }
  return placings;
}

/**
 * Result of a final (rules 2 to 11). With a single dance, its result is the
 * final result.
 *
 * NOT for official use yet (#650): a pilot has to compare it with the
 * scrutineering tool in place, without a single difference.
 */
export function computeFinal(dances: readonly DanceMarks[]): FinalResult {
  assertFinalMarks(dances);
  const results = dances.map(({ dance, marks }) => ({
    dance,
    placings: rankByMajority(marks),
  }));
  if (results.length === 1) {
    return { dances: results, placings: results[0].placings };
  }
  const summary = new Map<number, number[]>();
  for (const { placings } of results) {
    for (const placing of placings) {
      summary.set(placing.couple, [
        ...rowOf(summary, placing.couple),
        summaryPlace(placing),
      ]);
    }
  }
  return {
    dances: results,
    placings: rankFinalSummary(summary, marksOfAllDances(dances)),
  };
}

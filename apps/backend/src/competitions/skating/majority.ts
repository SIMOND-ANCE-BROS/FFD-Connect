/**
 * Rules 5 to 8 of the Skating System: ranking couples on the marks the judges
 * gave them. Used for one dance, and by rule 11 on the marks of every dance.
 */

/** Judges' marks (1 = best) of each couple, by back number. */
export type Marks = ReadonlyMap<number, readonly number[]>;

/** Why a couple has its place: the rules used, and a sentence for a scrutineer. */
export interface Placing {
  couple: number;
  /** First place of the tie when couples are inseparable. */
  place: number;
  /** Couples sharing this place, itself excluded; empty in nearly every case. */
  tiedWith: number[];
  rules: number[];
  explanation: string;
}

interface Tally {
  couple: number;
  count: number;
  sum: number;
}

export const absoluteMajority = (marks: number) => Math.floor(marks / 2) + 1;

/** What a table holds for a couple; nothing for a couple it does not know. */
export const rowOf = (
  table: ReadonlyMap<number, readonly number[]>,
  couple: number,
): readonly number[] => table.get(couple) ?? [];

/** Number and sum of the marks "`limit` and better". */
export function tally(
  couple: number,
  marks: readonly number[],
  limit: number,
): Tally {
  const counted = marks.filter((m) => m <= limit);
  return {
    couple,
    count: counted.length,
    sum: counted.reduce((total, m) => total + m, 0),
  };
}

/** More marks first (rules 6, 10), then the lower sum (rules 7a, 10b). */
export const byCountThenSum = (a: Tally, b: Tally) =>
  b.count - a.count || a.sum - b.sum;

/** Splits a sorted list where two neighbours are not equal. */
export function groupEqual<T>(
  sorted: readonly T[],
  compare: (a: T, b: T) => number,
): T[][] {
  const groups: T[][] = [];
  for (const item of sorted) {
    const last = groups.at(-1);
    if (last && compare(last[0], item) === 0) last.push(item);
    else groups.push([item]);
  }
  return groups;
}

export const column = (limit: number) =>
  limit === 1 ? "1re place" : `${limit} et mieux`;

const times = (n: number) => `${n} fois`;

/**
 * Orders couples that all have a majority in `limit`. A tie goes on to the
 * next columns for the tied couples only (rule 7b); a tie left in the last
 * column is final.
 */
function separate(
  marks: Marks,
  couples: readonly number[],
  limit: number,
  lastColumn: number,
): { couples: number[]; rules: number[]; explanation: string }[] {
  const tallies = couples
    .map((c) => tally(c, rowOf(marks, c), limit))
    .sort(byCountThenSum);
  return groupEqual(tallies, byCountThenSum).flatMap((group) => {
    const { count, sum } = group[0];
    const sameCount = tallies.filter((t) => t.count === count).length;
    const counted = `${column(limit)} : ${times(count)}`;
    if (group.length === 1) {
      const step =
        sameCount > 1
          ? { rules: [7], explanation: `${counted}, somme ${sum}` }
          : { rules: tallies.length > 1 ? [6] : [], explanation: counted };
      return [{ couples: [group[0].couple], ...step }];
    }
    const tied = group.map((t) => t.couple);
    const equal = `${counted}, somme ${sum}, à égalité`;
    if (limit >= lastColumn) {
      return [{ couples: tied, rules: [7], explanation: equal }];
    }
    return separate(marks, tied, limit + 1, lastColumn).map((step) => ({
      couples: step.couples,
      rules: [...step.rules, 7],
      explanation: `${equal} ; ${step.explanation}`,
    }));
  });
}

/**
 * Places every couple of `marks`, the first one at `firstPlace`, looking from
 * the column of that place on.
 */
export function rankByMajority(marks: Marks, firstPlace = 1): Placing[] {
  const all = [...marks.values()];
  const majority = absoluteMajority(all[0]?.length ?? 0);
  const lastColumn = Math.max(0, ...all.flat());
  const placings: Placing[] = [];
  let remaining = [...marks.keys()];

  for (let limit = firstPlace; remaining.length > 0; limit++) {
    const ready = remaining.filter(
      // Past the last column every mark counts: nobody can be left behind.
      (c) =>
        limit >= lastColumn ||
        tally(c, rowOf(marks, c), limit).count >= majority,
    );
    // Nobody had a majority in the column of the place under review: rule 8.
    const base = limit > firstPlace + placings.length ? 8 : 5;
    for (const step of separate(marks, ready, limit, lastColumn)) {
      const place = firstPlace + placings.length;
      for (const couple of step.couples) {
        placings.push({
          couple,
          place,
          tiedWith: step.couples.filter((c) => c !== couple),
          rules: [...new Set([base, ...step.rules])].sort((a, b) => a - b),
          explanation: `${step.explanation} (majorité : ${majority})`,
        });
      }
    }
    remaining = remaining.filter((c) => !ready.includes(c));
  }
  return placings;
}

import { InvalidMarksError } from "./final";

/** Couples one judge wants to see again, in one dance. */
export interface RecallSheet {
  judge: string;
  dance: string;
  couples: readonly number[];
}

export interface RecallResult {
  /** Recalls received by each couple, most recalled first. */
  totals: { couple: number; recalls: number }[];
  /** Couples through to the next round when the cut falls between two totals. */
  recalled: number[] | null;
  /**
   * Several couples are equal on the cut: the chairman picks one of these
   * two selections, the system never does.
   */
  choices: { fewer: number[]; more: number[] } | null;
}

/**
 * Rule 1: in the rounds before the final, each judge recalls exactly the
 * number of couples asked for, and the most recalled couples go through.
 */
export function countRecalls(
  couples: readonly number[],
  sheets: readonly RecallSheet[],
  requested: number,
): RecallResult {
  const totals = new Map(couples.map((c) => [c, 0]));
  for (const { judge, dance, couples: chosen } of sheets) {
    if (new Set(chosen).size !== requested || chosen.length !== requested) {
      throw new InvalidMarksError(
        `${dance}, juge ${judge} : ${chosen.length} couples rappelés au lieu de ${requested}`,
      );
    }
    for (const couple of chosen) {
      const total = totals.get(couple);
      if (total === undefined) {
        throw new InvalidMarksError(
          `${dance}, juge ${judge} : le couple ${couple} ne participe pas à ce tour`,
        );
      }
      totals.set(couple, total + 1);
    }
  }

  const sorted = [...totals]
    .map(([couple, recalls]) => ({ couple, recalls }))
    .sort((a, b) => b.recalls - a.recalls || a.couple - b.couple);
  const lastIn = sorted[requested - 1]?.recalls ?? 0;
  const more = sorted.filter((t) => t.recalls >= lastIn).map((t) => t.couple);
  if (more.length <= requested) {
    return { totals: sorted, recalled: more, choices: null };
  }
  const fewer = sorted.filter((t) => t.recalls > lastIn).map((t) => t.couple);
  return { totals: sorted, recalled: null, choices: { fewer, more } };
}

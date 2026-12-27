import type { Prisma } from "@prisma/client";
import { foldSearchText } from "../common/list-filters/search-fold";

/** Words beyond this one are ignored: each adds a condition to the query. */
const MAX_WORDS = 6;

const contains = (value: string) => ({
  contains: value,
  mode: "insensitive" as const,
});

/** Words of a typed search, as typed. */
export const searchWords = (search: string): string[] =>
  search
    .trim()
    .split(/\s+/)
    // A word made of accents only folds to nothing and would match every row.
    .filter((word) => foldSearchText(word) !== "")
    .slice(0, MAX_WORDS);

/**
 * People matching a typed search: every word is in the first name, the last
 * name, the e-mail or the licence number, so « Zoé Martin » and « Martin Zoé »
 * both work. Names ignore accents (#566).
 */
export const userSearchWhere = (words: string[]): Prisma.UserWhereInput => ({
  AND: words.map((word) => ({
    OR: [
      { firstNameSearch: contains(foldSearchText(word)) },
      { lastNameSearch: contains(foldSearchText(word)) },
      { email: contains(word) },
      { license: { is: { number: contains(word) } } },
    ],
  })),
});

export const clubSearchWhere = (words: string[]): Prisma.ClubWhereInput => ({
  AND: words.map((word) => ({ nameSearch: contains(foldSearchText(word)) })),
});

/**
 * Puts first the labels that start with the search, then those that contain it
 * whole, then the other matches; the given order is kept within each. Matching
 * word by word is loose: « Club A » is in every « Club … a… ».
 */
export function byRelevance<T>(
  rows: T[],
  search: string,
  labelsOf: (row: T) => string[],
): T[] {
  const wanted = foldSearchText(search.trim().replace(/\s+/g, " "));
  const rank = (row: T): number => {
    const labels = labelsOf(row).map(foldSearchText);
    if (labels.some((label) => label.startsWith(wanted))) return 0;
    return labels.some((label) => label.includes(wanted)) ? 1 : 2;
  };
  return rows
    .map((row) => ({ row, rank: rank(row) }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ row }) => row);
}

/** Title or city. The city has no folded copy: its accents count. */
export const competitionSearchWhere = (
  words: string[],
): Prisma.CompetitionWhereInput => ({
  AND: words.map((word) => ({
    OR: [
      { titleSearch: contains(foldSearchText(word)) },
      { city: contains(word) },
    ],
  })),
});

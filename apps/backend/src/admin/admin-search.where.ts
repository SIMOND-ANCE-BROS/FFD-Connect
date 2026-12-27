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

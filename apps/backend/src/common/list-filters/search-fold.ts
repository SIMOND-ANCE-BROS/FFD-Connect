import { UNACCENT_RULES } from "./unaccent-rules";

/**
 * Accent- and case-insensitive text search of the back-office (#566).
 *
 * PostgreSQL keeps folded copies of the searchable text columns
 * (`firstNameSearch`, `titleSearch`…): generated columns of
 * `ffd_search_fold(col)` = `lower(unaccent(col))` with ς → σ, see migration
 * 20261218120000_admin_accent_insensitive_search. A search value is folded
 * here the same way and matched against those columns, so « Zoe » finds
 * « Zoé », « eloise » finds « Éloïse » and « N'Diaye » finds « N’Diaye ».
 * Queries stay plain Prisma filters: no raw SQL.
 *
 * Same table as unaccent ({@link UNACCENT_RULES}), so both sides agree on
 * every character; the parity test checks it against the real database.
 */

/** `value` without accents nor case, like `ffd_search_fold` in PostgreSQL. */
export function foldSearchText(value: string): string {
  let unaccented = "";
  for (const char of value) unaccented += UNACCENT_RULES[char] ?? char;
  return (
    unaccented
      .toLowerCase()
      // JavaScript lower-cases a word-final Σ to ς, PostgreSQL to σ: both
      // sides use σ (ffd_search_fold translates ς too).
      .replace(/ς/g, "σ")
  );
}
